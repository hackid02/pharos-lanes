import { JsonRpcProvider, Interface, getAddress, formatEther, formatUnits } from 'ethers';
import { SPONSOR_REGISTRY, WATER_LEVEL_GAS } from './preflight.js';

/**
 * Pool monitor for one payer: the things that silently stop sponsorship.
 * Registry health (locked balance vs water level, gas-price cap, pending exit, pause), burn rate and runway
 * measured from the chain itself (lockedBalanceOf now vs `window` blocks ago — no waiting needed for a rate),
 * recent sponsored activity, and per-sender quota headroom when the sponsor exposes remainingBudgetWei.
 */

const registryIface = new Interface([
  'function lockedBalanceOf(address) view returns (uint256)',
  'function maxGasPriceOf(address) view returns (uint256)',
  'function withdrawalOf(address) view returns (uint256 amount, uint256 readyBlock)',
  'function paused() view returns (bool)',
]);
const quotaIface = new Interface(['function remainingBudgetWei(address) view returns (uint256)']);

export type Level = 'ok' | 'warn' | 'alert';
export interface WatchInput {
  sponsor: string;
  senders?: string[];
  /** Blocks to measure the burn rate over (public RPC caps getLogs at 1000). */
  window?: number;
  /** Reserve per call used for quota headroom (default 150,000 gas × 1 gwei). */
  reserveWei?: bigint;
  /** Warn when runway drops below this many hours. */
  minRunwayHours?: number;
}

export interface WatchSnapshot {
  at: string;
  block: number;
  sponsor: string;
  level: Level;
  alerts: { level: Level; what: string }[];
  registry: { lockedWei: string; capWei: string; waterLevelWei: string; headroomWei: string; exitAmountWei: string; exitReadyBlock: number; paused: boolean } | null;
  /** sponsoredTxs = distinct txs that emitted a sponsor event in blocks (N-window, N]. */
  burn: { windowBlocks: number; windowSeconds: number; spentWei: string; perHourWei: string; runwayHours: number | null; sponsoredTxs: number } | null;
  senders: { sender: string; remainingWei: string; calls: string }[];
}

export async function watchOnce(p: JsonRpcProvider, input: WatchInput): Promise<WatchSnapshot> {
  const sponsor = getAddress(input.sponsor);
  const head = await p.getBlock('latest');
  if (!head) throw new Error('no latest block');
  const window = Math.min(input.window ?? 1000, 1000);
  const past = Math.max(0, head.number - window);
  const alerts: WatchSnapshot['alerts'] = [];
  const reg = async (fn: string, args: unknown[], tag: number) =>
    registryIface.decodeFunctionResult(fn, await p.call({ to: SPONSOR_REGISTRY, data: registryIface.encodeFunctionData(fn, args), blockTag: tag }));

  let registry: WatchSnapshot['registry'] = null;
  let burn: WatchSnapshot['burn'] = null;
  try {
    const [[lockedRaw], [capRaw], wd, [paused], [lockedPastRaw], pastBlock] = await Promise.all([
      reg('lockedBalanceOf', [sponsor], head.number), reg('maxGasPriceOf', [sponsor], head.number), reg('withdrawalOf', [sponsor], head.number),
      reg('paused', [], head.number), reg('lockedBalanceOf', [sponsor], past), p.getBlock(past),
    ]);
    const locked = BigInt(lockedRaw), cap = BigInt(capRaw), lockedPast = BigInt(lockedPastRaw);
    const water = cap * WATER_LEVEL_GAS;
    const headroom = locked - water;
    registry = {
      lockedWei: locked.toString(), capWei: cap.toString(), waterLevelWei: water.toString(), headroomWei: headroom.toString(),
      exitAmountWei: wd[0].toString(), exitReadyBlock: Number(wd[1]), paused,
    };
    if (paused) alerts.push({ level: 'alert', what: 'SponsorRegistry is paused' });
    if (cap === 0n) alerts.push({ level: 'alert', what: 'no gas-price cap: not a funded payer, every tx is refused' });
    if (wd[0] > 0n) alerts.push({ level: 'alert', what: `exit pending (${formatEther(wd[0])} PROS, ready at block ${wd[1]}): sponsorship stopped (TX_SPONSOR_WITHDRAW_PENDING)` });
    if (cap > 0n && locked < water) alerts.push({ level: 'alert', what: `below water level: locked ${formatEther(locked)} < ~${formatEther(water)} PROS (TX_SPONSOR_BELOW_WATER_LEVEL)` });
    else if (cap > 0n && headroom * 100n < water) alerts.push({ level: 'warn', what: `headroom ${formatEther(headroom)} PROS is under 1% of the water level: a small top-up shortfall or cap raise stops sponsorship` });

    const seconds = pastBlock ? head.timestamp - pastBlock.timestamp : 0;
    const spent = lockedPast - locked; // top-ups make this negative: then the rate is unknown
    const perHour = seconds > 0 && spent > 0n ? (spent * 3600n) / BigInt(seconds) : 0n;
    const runway = perHour > 0n ? Number((headroom * 100n) / perHour) / 100 : null;
    let sponsoredTxs = 0;
    try { sponsoredTxs = new Set((await p.getLogs({ address: sponsor, fromBlock: past + 1, toBlock: head.number })).map(l => l.transactionHash)).size; } catch { /* logs optional */ }
    burn = { windowBlocks: head.number - past, windowSeconds: seconds, spentWei: spent.toString(), perHourWei: perHour.toString(), runwayHours: runway, sponsoredTxs };
    if (runway !== null && runway < (input.minRunwayHours ?? 24) && headroom > 0n)
      alerts.push({ level: 'warn', what: `runway ~${runway.toFixed(1)} h at the current burn (${formatEther(perHour)} PROS/h) before the water level` });
  } catch (e: any) {
    alerts.push({ level: 'warn', what: `could not read SponsorRegistry: ${e?.shortMessage || e?.message}` });
  }

  const reserve = input.reserveWei ?? 150_000n * 1_000_000_000n;
  const senders: WatchSnapshot['senders'] = [];
  for (const s of input.senders ?? []) {
    try {
      const ret = await p.call({ to: sponsor, data: quotaIface.encodeFunctionData('remainingBudgetWei', [s]) });
      if (ret.length < 66) continue;
      const rem = BigInt(ret);
      const calls = rem / reserve;
      senders.push({ sender: getAddress(s), remainingWei: rem.toString(), calls: calls.toString() });
      if (calls === 0n) alerts.push({ level: 'alert', what: `${getAddress(s)} has no quota left for a ${formatEther(reserve)} PROS reserve` });
      else if (calls < 3n) alerts.push({ level: 'warn', what: `${getAddress(s)} has quota for ${calls} more call(s)` });
    } catch { /* sponsor has no remainingBudgetWei */ }
  }

  const level: Level = alerts.some(a => a.level === 'alert') ? 'alert' : alerts.length ? 'warn' : 'ok';
  return { at: new Date(head.timestamp * 1000).toISOString(), block: head.number, sponsor, level, alerts, registry, burn, senders };
}

export function formatSnapshot(s: WatchSnapshot): string {
  const r = s.registry, b = s.burn;
  const icon = { ok: '✅', warn: '⚠️ ', alert: '⛔' }[s.level];
  const L = [`${icon} ${s.at} block ${s.block} · sponsor ${s.sponsor}`];
  if (r) L.push(`   locked ${formatEther(r.lockedWei)} PROS · water ~${formatEther(r.waterLevelWei)} (cap ${formatUnits(r.capWei, 'gwei')} gwei) · headroom ${formatEther(r.headroomWei)}${r.paused ? ' · REGISTRY PAUSED' : ''}${BigInt(r.exitAmountWei) > 0n ? ' · EXIT PENDING' : ''}`);
  if (b) L.push(`   last ${b.windowBlocks} blocks (${Math.round(b.windowSeconds / 60)} min): spent ${BigInt(b.spentWei) >= 0n ? formatEther(b.spentWei) : 'n/a (top-up)'} PROS, ${b.sponsoredTxs} tx(s) with sponsor events · ${b.runwayHours === null ? 'runway: no burn measured' : `runway ~${b.runwayHours.toFixed(1)} h`}`);
  for (const x of s.senders) L.push(`   ${x.sender} quota ${formatEther(x.remainingWei)} PROS (~${x.calls} call(s))`);
  for (const a of s.alerts) L.push(`   ${a.level === 'alert' ? '⛔' : '⚠️ '} ${a.what}`);
  return L.join('\n');
}

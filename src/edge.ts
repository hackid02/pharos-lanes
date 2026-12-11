import { JsonRpcProvider, Interface, getAddress, formatEther, formatUnits, toQuantity } from 'ethers';
import { encodeWillPay, decodeWillPay, CTX_TUPLE, CHAIN_ID } from './sponsor.js';

/**
 * Exact edges of a sponsor's policy, found with free eth_calls (nothing is sent):
 *
 *   gas cap:  the largest gasLimit willPay approves, and that +1 (declined)
 *   budget:   a request whose reserve (gasLimit × maxFeePerGas) is EXACTLY the sender's remaining budget
 *             (approved), and one that is exactly 1 wei more (declined)
 *
 * The decision is willPay itself, called as the sender (what the node does), all pinned to one block so the
 * pairs see identical state. checkPayment, when the sponsor has it, only adds the reason. Sponsor-agnostic:
 * the gas cap is found by binary search; the budget edge needs a remainingBudgetWei(address) view.
 */

const quotaIface = new Interface([
  'function remainingBudgetWei(address) view returns (uint256)',
  `function checkPayment(${CTX_TUPLE} ctx) view returns (uint8 decision, uint256 reserveWei, uint256 remainingWei)`,
]);
const DECISIONS = ['Approved', 'Paused', 'WrongChain', 'SenderMismatch', 'NotSingleCall', 'WrongTarget',
  'NonZeroValue', 'WrongSelector', 'GasLimitTooHigh', 'InsufficientBudget'];

export interface EdgeInput {
  sender: string;
  sponsor: string;
  target: string;
  data: string;
  value?: bigint;
  payerData?: string;
  /** Pin every call to this block (default: latest at start). */
  block?: number;
  /** Upper bound for the gas-cap search (default 30,000,000). */
  maxSearchGas?: bigint;
}

export interface EdgeProbe {
  gasLimit: string;
  maxFeePerGas: string;
  reserveWei: string;
  willPay: boolean;
  /** checkPayment's decision name, when the sponsor has checkPayment. */
  reason: string | null;
}

export interface EdgeResult {
  sender: string;
  sponsor: string;
  block: number;
  remainingWei: string | null;
  gasCap: { approved: EdgeProbe; declined: EdgeProbe } | null;
  budget: {
    exact: boolean;
    approved: EdgeProbe;
    declined: EdgeProbe;
    /** declined.reserve − approved.reserve, in wei (1 when exact). */
    gapWei: string;
  } | null;
  /** How many calls at the recommended plan (if given) the remaining budget covers. */
  callsLeft?: { gasLimit: string; maxFeePerGas: string; reserveWei: string; calls: string };
  rule: string;
  ok: boolean;
  notes: string[];
}

export async function quotaEdge(
  p: JsonRpcProvider,
  input: EdgeInput & { plan?: { gasLimit: bigint; maxFeePerGas: bigint } },
): Promise<EdgeResult> {
  const sender = getAddress(input.sender);
  const sponsor = getAddress(input.sponsor);
  const target = getAddress(input.target);
  const value = input.value ?? 0n;
  const block = input.block ?? (await p.getBlockNumber());
  const tag = toQuantity(block);
  const nonce = BigInt(await p.getTransactionCount(sender, block));
  const notes: string[] = [];

  const call = async (to: string, data: string, from?: string) =>
    p.send('eth_call', [{ to, data, ...(from ? { from } : {}) }, tag]) as Promise<string>;

  const probe = async (gasLimit: bigint, maxFeePerGas: bigint): Promise<EdgeProbe> => {
    const ctx = { sender, nonce, gasLimit, maxFeePerGas, priorityFee: 0n, calls: [{ to: target, value, data: input.data }], payerData: input.payerData };
    let ok = false;
    try { ok = decodeWillPay(await call(sponsor, encodeWillPay(ctx), sender)); } catch { ok = false; }
    let reason: string | null = null;
    try {
      const ret = await call(sponsor, quotaIface.encodeFunctionData('checkPayment', [[CHAIN_ID, sender, nonce, gasLimit, maxFeePerGas, 0n,
        [[target, value, input.data]], input.payerData ?? '0x']]));
      const [d] = quotaIface.decodeFunctionResult('checkPayment', ret);
      reason = DECISIONS[Number(d)] ?? `decision ${d}`;
    } catch { /* no checkPayment */ }
    return { gasLimit: gasLimit.toString(), maxFeePerGas: maxFeePerGas.toString(), reserveWei: (gasLimit * maxFeePerGas).toString(), willPay: ok, reason };
  };

  // Remaining budget (sponsors with a remainingBudgetWei view)
  let remaining: bigint | null = null;
  try {
    const ret = await call(sponsor, quotaIface.encodeFunctionData('remainingBudgetWei', [sender]));
    if (ret.length >= 66) remaining = BigInt(ret.slice(0, 66));
  } catch { /* none */ }

  // 1. Gas cap: binary search the largest approved gasLimit at a 1-wei fee (so budget never binds).
  let gasCap: EdgeResult['gasCap'] = null;
  const lowGas = 21_000n;
  const hi0 = input.maxSearchGas ?? 30_000_000n;
  const base = await probe(lowGas, 1n);
  if (!base.willPay) {
    notes.push(`willPay declines even gasLimit ${lowGas} at 1 wei/gas (${base.reason ?? 'no reason exposed'}): the sender is not eligible, so no edge exists.`);
  } else {
    const top = await probe(hi0, 1n);
    if (top.willPay) notes.push(`no gas cap up to ${hi0}: willPay approves gasLimit ${hi0}.`);
    else {
      let lo = lowGas, hi = hi0; // lo approved, hi declined
      while (hi - lo > 1n) { const mid = (lo + hi) / 2n; if ((await probe(mid, 1n)).willPay) lo = mid; else hi = mid; }
      gasCap = { approved: await probe(lo, 1n), declined: await probe(hi, 1n) };
    }
  }

  // 2. Budget edge: reserve == remaining (approve) vs remaining + 1 (decline).
  let budget: EdgeResult['budget'] = null;
  const capG = gasCap ? BigInt(gasCap.approved.gasLimit) : hi0;
  if (base.willPay && remaining !== null && remaining > 0n) {
    // A gasLimit in [21000, cap] that divides N exactly, so gasLimit × fee == N. Search downwards from the cap.
    const divisor = (n: bigint) => { for (let g = capG; g >= lowGas; g--) if (n % g === 0n) return g; return null; };
    const g1 = divisor(remaining), g2 = divisor(remaining + 1n);
    // Approved side: reserve == budget exactly if some gasLimit factors it, else the largest fit at the cap.
    const a = g1 ? await probe(g1, remaining / g1) : await probe(capG, remaining / capG);
    // Declined side: reserve == budget + 1 wei if factorable, else the next fee step above the approved row.
    const aG = BigInt(a.gasLimit), aF = BigInt(a.maxFeePerGas);
    const d = g2 ? await probe(g2, (remaining + 1n) / g2) : await probe(aG, aF + 1n);
    const exact = Boolean(g1 && g2);
    if (!exact) notes.push(`${g1 ? 'reserve == budget is exact' : `no gasLimit in [${lowGas}, ${capG}] factors the budget`}; ${g2 ? 'budget + 1 wei is exact' : `no gasLimit in range factors budget + 1 (${remaining + 1n}), so the declined row is the next fee step`}.`);
    budget = { exact, approved: a, declined: d, gapWei: (BigInt(d.reserveWei) - BigInt(a.reserveWei)).toString() };
  } else if (base.willPay && remaining === null) {
    notes.push('sponsor has no remainingBudgetWei(address) view: budget edge not probed.');
  }

  let callsLeft: EdgeResult['callsLeft'];
  if (remaining !== null && input.plan) {
    const r = input.plan.gasLimit * input.plan.maxFeePerGas;
    callsLeft = { gasLimit: input.plan.gasLimit.toString(), maxFeePerGas: input.plan.maxFeePerGas.toString(), reserveWei: r.toString(), calls: (r > 0n ? remaining / r : 0n).toString() };
  }

  const parts: string[] = [];
  if (gasCap) parts.push(`gasLimit ≤ ${gasCap.approved.gasLimit}`);
  if (budget) parts.push(`gasLimit × maxFeePerGas ≤ remaining budget${budget.exact ? ' (equality approved, +1 wei declined)' : BigInt(budget.approved.reserveWei) === remaining ? ' (equality approved)' : ''}`);
  const ok = (!gasCap || (gasCap.approved.willPay && !gasCap.declined.willPay)) && (!budget || (budget.approved.willPay && !budget.declined.willPay));
  return {
    sender, sponsor, block, remainingWei: remaining?.toString() ?? null, gasCap, budget, callsLeft,
    rule: parts.length ? `approve iff ${parts.join(' and ')}` : 'no edge found',
    ok, notes,
  };
}

export function formatEdge(r: EdgeResult, label?: string): string {
  const who = label ? `${label} ${r.sender}` : r.sender;
  const gw = (w: string) => `${formatUnits(BigInt(w), 'gwei')} gwei`;
  const row = (x: EdgeProbe) => `gasLimit ${x.gasLimit.padStart(8)} × ${gw(x.maxFeePerGas).padStart(22)} = ${x.reserveWei.padStart(20)} wei → willPay ${x.willPay ? 'true ' : 'false'}${x.reason ? ` (${x.reason})` : ''}`;
  const L = [`\nQuota edges  sender ${who} · sponsor ${r.sponsor} · block ${r.block}`];
  if (r.remainingWei !== null) L.push(`  remaining budget ${r.remainingWei} wei (${formatEther(BigInt(r.remainingWei))} PROS)`);
  if (r.gasCap) L.push('\n  Gas cap', `    ✅ ${row(r.gasCap.approved)}`, `    ⛔ ${row(r.gasCap.declined)}`);
  if (r.budget) L.push(`\n  Budget${r.budget.exact ? ' (exact: reserve == remaining, then +1 wei)' : ` (rows ${r.budget.gapWei} wei apart)`}`, `    ✅ ${row(r.budget.approved)}`, `    ⛔ ${row(r.budget.declined)}`);
  if (r.callsLeft) L.push(`\n  At the recommended plan (gasLimit ${r.callsLeft.gasLimit}, ${gw(r.callsLeft.maxFeePerGas)}): ${r.callsLeft.calls} sponsored call(s) left`);
  for (const n of r.notes) L.push(`  note: ${n}`);
  L.push(`\n${r.ok ? '✅' : '❌'} Rule: ${r.rule}\n`);
  return L.join('\n');
}

export function edgeMarkdown(r: EdgeResult, label?: string): string {
  const c = (x: string) => '`' + x + '`';
  const gw = (w: string) => `${formatUnits(BigInt(w), 'gwei')} gwei`;
  const tr = (k: string, x: EdgeProbe) => `| ${k} | ${x.gasLimit} | ${gw(x.maxFeePerGas)} | ${c(x.reserveWei)} | ${x.willPay ? '**true**' : 'false'} | ${x.reason ?? ''} |`;
  const L = [`### Lanes quota edges: ${label ? `${label} ` : ''}${c(r.sender)}`, '',
    `Sponsor ${c(r.sponsor)} · block ${r.block} · Pharos Atlantic (688689). Every row is a free ${c('eth_call')} of ${c('willPay')} as the sender, pinned to the same block; nothing was sent.`, ''];
  if (r.remainingWei !== null) L.push(`Remaining budget: ${c(r.remainingWei)} wei (${formatEther(BigInt(r.remainingWei))} PROS)`, '');
  L.push('| Edge | gasLimit | maxFeePerGas | reserve (wei) | willPay | checkPayment |', '|---|---|---|---|---|---|');
  if (r.gasCap) L.push(tr('gas cap', r.gasCap.approved), tr('gas cap + 1', r.gasCap.declined));
  if (r.budget) L.push(tr(BigInt(r.budget.approved.reserveWei) === BigInt(r.remainingWei!) ? 'reserve = budget' : 'largest fit', r.budget.approved), tr(BigInt(r.budget.declined.reserveWei) === BigInt(r.remainingWei!) + 1n ? 'reserve = budget + 1 wei' : 'next fee step', r.budget.declined));
  L.push('');
  if (r.callsLeft) L.push(`At the recommended plan (gasLimit ${r.callsLeft.gasLimit}, ${gw(r.callsLeft.maxFeePerGas)}) the budget covers **${r.callsLeft.calls}** more sponsored call(s).`, '');
  for (const n of r.notes) L.push(`> ${n}`, '');
  L.push(`${r.ok ? '✅' : '❌'} **Rule:** ${r.rule}`);
  return L.join('\n');
}

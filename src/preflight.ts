import { JsonRpcProvider, Interface, getAddress, formatEther, formatUnits, toQuantity } from 'ethers';
import { encodeWillPay, decodeWillPay, CTX_TUPLE } from './sponsor.js';
import { footprint, Footprint } from './footprint.js';
import { recentSponsoredTxs, writeEvidence, WriteEvidence, HISTORY_LOOKBACK_BLOCKS } from './history.js';
import { analyze, Report } from './analyze.js';
import { traceWillPay, NONDETERMINISTIC } from './trace.js';
import { traceEvidence } from './audit.js';

export const SPONSOR_REGISTRY = '0x6971878D08a820dCd2ac83a879752788aDE4F6C5';

/**
 * Water level ≈ cap × WATER_LEVEL_GAS. Organizer docs: ~200 PROS at a 10 gwei cap, ~400 PROS at 20 gwei,
 * i.e. ~2e10 gas-equivalents. It's an estimate; the exact value depends on block parameters.
 */
export const WATER_LEVEL_GAS = 20_000_000_000n;
const BUFFER_BPS = 12000n; // +20%, same as the starter kit
const BLOAT_FACTOR_BPS = 15000n; // warn when gasLimit > 1.5 × recommended

const registryIface = new Interface([
  'function lockedBalanceOf(address) view returns (uint256)',
  'function maxGasPriceOf(address) view returns (uint256)',
  'function withdrawalOf(address) view returns (uint256 amount, uint256 readyBlock)',
  'function paused() view returns (bool)',
]);
const quotaIface = new Interface([
  'function remainingBudgetWei(address) view returns (uint256)',
  `function checkPayment(${CTX_TUPLE} ctx) view returns (uint8 decision, uint256 reserveWei, uint256 remainingWei)`,
]);
// ChallengeSponsor's Decision enum (other sponsors without checkPayment are simply skipped).
const DECISIONS = ['Approved', 'Paused', 'WrongChain', 'SenderMismatch', 'NotSingleCall', 'WrongTarget',
  'NonZeroValue', 'WrongSelector', 'GasLimitTooHigh', 'InsufficientBudget'];
const KNOWN_ERRORS: Record<string, string> = {
  '0x08c379a0': 'Error(string)',
  '0x4e487b71': 'Panic(uint256)',
  '0xaf458c07': 'ZeroInput()', // ReferenceApp.run(0)
};

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';
export interface Check {
  id: string;
  status: CheckStatus;
  title: string;
  detail: string;
  fix?: string;
}

export interface PreflightInput {
  sender: string;
  sponsor: string;
  target: string;
  data: string;
  value?: bigint;
  payerData?: string;
  /** Leave undefined to use the recommended ceil(estimate × 1.2). */
  gasLimit?: bigint;
  /** Leave undefined to use 2 × baseFee + tip (the kit uses eth_gasPrice, which over-reserves quota ~10× on Atlantic). */
  maxFeePerGas?: bigint;
  priorityFee?: bigint;
  /** Other senders to test parallel safety against. */
  peers?: string[];
  /** Recent real sponsored txs to use as write evidence (0 = off). */
  history?: number;
  txEvidence?: string[];
  /** Trace willPay locally (policy rules + exact write set). Default true. */
  trace?: boolean;
}

export interface PreflightResult {
  verdict: 'GO' | 'WARN' | 'BLOCK';
  sender: string;
  sponsor: string;
  block: number;
  plan: {
    gasLimit: string;
    estimatedGas: string | null;
    recommendedGasLimit: string | null;
    maxFeePerGas: string;
    reserveWei: string;
    reservePros: string;
  };
  checks: Check[];
  lanes: Report | null;
}

const errText = (e: any) => e?.error?.message || e?.info?.error?.message || e?.shortMessage || e?.message || String(e);

function revertReason(e: any): string {
  const data: string | undefined = e?.data ?? e?.error?.data ?? e?.info?.error?.data;
  if (typeof data === 'string' && data.length >= 10) {
    const sel = data.slice(0, 10);
    if (sel === '0x08c379a0') {
      try { return `Error("${new Interface(['function Error(string)']).decodeFunctionData('Error', data)[0]}")`; } catch { /* fallthrough */ }
    }
    return `${KNOWN_ERRORS[sel] ?? 'custom error'} ${sel}`;
  }
  return errText(e);
}

async function tryCall(p: JsonRpcProvider, to: string, data: string, from?: string) {
  try { return { ok: true as const, ret: await p.call({ to, data, from }) }; } catch (e) { return { ok: false as const, err: e }; }
}

/**
 * Pre-inclusion rejection codes as the Atlantic node returns them. The starter kit's table says 159/160/161;
 * on Atlantic the gas-price refusal is errcode 165 (verified live: evidence/errcode-probe-gasprice.json).
 * Below-water-level is reported as 164 by other teams (unverified by us). Names are what matter.
 */
export const REJECTIONS = {
  gasPriceTooHigh: 'TX_SPONSOR_GASPRICE_TOO_HIGH (errcode 165, verified on Atlantic)',
  belowWaterLevel: 'TX_SPONSOR_BELOW_WATER_LEVEL (errcode 164 reported on Atlantic; kit lists 159)',
  withdrawPending: 'TX_SPONSOR_WITHDRAW_PENDING (kit lists 161)',
} as const;

/**
 * Everything worth knowing before signing a sponsored (0x53) tx — without sending anything.
 * Covers the pre-inclusion rejections, the sponsor's decision, target reverts that would still burn quota,
 * gasLimit bloat that over-reserves quota, the node's own sponsored simulation, and parallel safety (Lanes).
 */
export async function preflight(p: JsonRpcProvider, input: PreflightInput): Promise<PreflightResult> {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  const sender = getAddress(input.sender);
  const sponsor = getAddress(input.sponsor);
  const target = getAddress(input.target);
  const value = input.value ?? 0n;
  const tip = input.priorityFee ?? 0n;
  const block = await p.getBlock('latest');
  if (!block) throw new Error('could not read latest block');

  // 1. Chain
  const chainId = BigInt(await p.send('eth_chainId', []));
  add(chainId === 688689n
    ? { id: 'chain', status: 'pass', title: 'Chain', detail: 'Pharos Atlantic (688689)' }
    : { id: 'chain', status: 'fail', title: 'Chain', detail: `chainId ${chainId}, expected 688689`, fix: 'Point --rpc at an Atlantic endpoint.' });

  // 2. Sender activated
  const [nonce, balance] = await Promise.all([p.getTransactionCount(sender), p.getBalance(sender)]);
  add(nonce > 0 || balance > 0n
    ? { id: 'sender-activated', status: 'pass', title: 'Sender activated', detail: `nonce ${nonce}, balance ${formatEther(balance)} PROS` }
    : { id: 'sender-activated', status: 'fail', title: 'Sender activated', detail: 'account does not exist on-chain (nonce 0, balance 0)', fix: 'Receive any PROS (faucet) once to create the account; 0x53 needs an existing sender.' });

  // 3. Payer type
  const code = await p.getCode(sponsor);
  add(code !== '0x'
    ? { id: 'payer-type', status: 'info', title: 'Payer type', detail: 'contract payer — willPay(ctx) decides' }
    : { id: 'payer-type', status: 'warn', title: 'Payer type', detail: 'EOA payer — needs a payer signature; willPay checks below do not apply', fix: 'Use a contract sponsor, or co-sign as the payer.' });

  // 4. Fee plan
  const gasPrice = BigInt(await p.send('eth_gasPrice', []));
  const baseFee = block.baseFeePerGas ?? gasPrice;
  // Quota is reserved at gasLimit × maxFeePerGas, but the fee charged is gasUsed × (baseFee + tip).
  // The kit signs at max(eth_gasPrice, baseFee + tip) = 10 gwei on Atlantic, 10× the 1 gwei base fee, so every
  // call reserves ~10× the quota it ends up costing. Default to 2 × baseFee + tip instead (headroom for one
  // base-fee doubling); measured on-chain: same fee, 5× less quota (evidence/send-guarded.md).
  const efficient = 2n * baseFee + tip;
  const maxFeePerGas = input.maxFeePerGas ?? efficient;
  if (maxFeePerGas < baseFee + tip)
    add({ id: 'fee-floor', status: 'fail', title: 'Fee floor', detail: `maxFeePerGas ${formatUnits(maxFeePerGas, 'gwei')} gwei < baseFee ${formatUnits(baseFee, 'gwei')} gwei`, fix: `Use at least ${formatUnits(baseFee + tip, 'gwei')} gwei.` });
  else
    add({ id: 'fee-floor', status: 'pass', title: 'Fee floor', detail: `maxFeePerGas ${formatUnits(maxFeePerGas, 'gwei')} gwei ≥ baseFee ${formatUnits(baseFee, 'gwei')} gwei` });
  if (maxFeePerGas > 4n * (baseFee + tip)) {
    const x = Number((maxFeePerGas * 10n) / (baseFee + tip)) / 10;
    add({ id: 'fee-reserve', status: 'warn', title: 'Quota per call', detail: `maxFeePerGas is ${x}× baseFee + tip: quota is reserved at gasLimit × maxFeePerGas but the fee is gasUsed × ${formatUnits(baseFee + tip, 'gwei')} gwei, so each call burns ~${Math.round(x)}× the quota it costs${maxFeePerGas === gasPrice ? ' (eth_gasPrice is not the fee on Atlantic)' : ''}`, fix: `Sign with maxFeePerGas ${formatUnits(efficient, 'gwei')} gwei (2 × baseFee + tip): same fee, ${Math.round(Number((maxFeePerGas * 10n) / efficient) / 10)}× more calls per budget.` });
  }

  // 5. Registry: pending exit, gas-price cap, water level
  const reg = async (fn: string, args: unknown[] = []) =>
    registryIface.decodeFunctionResult(fn, await p.call({ to: SPONSOR_REGISTRY, data: registryIface.encodeFunctionData(fn, args) }));
  try {
    const [[locked], [cap], wd, [regPaused]] = await Promise.all([
      reg('lockedBalanceOf', [sponsor]), reg('maxGasPriceOf', [sponsor]), reg('withdrawalOf', [sponsor]), reg('paused'),
    ]);
    if (regPaused) add({ id: 'registry-paused', status: 'fail', title: 'Registry', detail: 'SponsorRegistry is paused' });
    add(wd[0] > 0n
      ? { id: 'payer-exit', status: 'fail', title: 'Payer exit', detail: `exit of ${formatEther(wd[0])} PROS pending — sponsors nothing — ${REJECTIONS.withdrawPending}`, fix: 'Pick another sponsor.' }
      : { id: 'payer-exit', status: 'pass', title: 'Payer exit', detail: 'no exit pending' });
    if (cap === 0n)
      add({ id: 'gas-price-cap', status: 'fail', title: 'Gas-price cap', detail: `payer has no cap set in SponsorRegistry — not a funded sponsor; the RPC refuses every tx (${REJECTIONS.gasPriceTooHigh})`, fix: 'The sponsor owner must lock funds and setMaxGasPrice.' });
    else
      add(maxFeePerGas <= cap
        ? { id: 'gas-price-cap', status: 'pass', title: 'Gas-price cap', detail: `${formatUnits(maxFeePerGas, 'gwei')} gwei ≤ payer cap ${formatUnits(cap, 'gwei')} gwei` }
        : { id: 'gas-price-cap', status: 'fail', title: 'Gas-price cap', detail: `${formatUnits(maxFeePerGas, 'gwei')} gwei > payer cap ${formatUnits(cap, 'gwei')} gwei — the RPC rejects it before inclusion: ${REJECTIONS.gasPriceTooHigh}`, fix: `Sign with maxFeePerGas ≤ ${formatUnits(cap, 'gwei')} gwei.` });
    const water = cap * WATER_LEVEL_GAS;
    if (cap > 0n)
      add(locked >= water
        ? { id: 'water-level', status: 'pass', title: 'Water level', detail: `locked ${formatEther(locked)} PROS ≥ ~${formatEther(water)} PROS needed at a ${formatUnits(cap, 'gwei')} gwei cap` }
        : { id: 'water-level', status: locked >= (water * 9n) / 10n ? 'warn' : 'fail', title: 'Water level', detail: `locked ${formatEther(locked)} PROS < ~${formatEther(water)} PROS (estimate) — likely ${REJECTIONS.belowWaterLevel}`, fix: 'The sponsor needs more locked balance, or a lower cap.' });
  } catch (e) {
    add({ id: 'registry', status: 'warn', title: 'Registry', detail: `could not read SponsorRegistry: ${errText(e)}` });
  }

  // 6. Gas sizing (sponsored estimate includes willPay; fall back to a plain estimate)
  let estimatedGas: bigint | null = null;
  let estimateKind = 'sponsored';
  try {
    estimatedGas = BigInt(await p.send('eth_estimateGas', [{
      from: sender, to: target, data: input.data, value: toQuantity(value),
      maxFeePerGas: toQuantity(maxFeePerGas), maxPriorityFeePerGas: toQuantity(tip),
      payer: sponsor, payerData: input.payerData ?? '0x',
      ...(input.gasLimit ? { gas: toQuantity(input.gasLimit) } : { gas: toQuantity(300_000) }),
    }, 'latest']));
  } catch {
    try {
      estimatedGas = BigInt(await p.send('eth_estimateGas', [{ from: sender, to: target, data: input.data, value: toQuantity(value) }, 'latest']));
      estimateKind = 'plain (sponsored estimate failed — sponsor overhead not included)';
    } catch { estimatedGas = null; }
  }
  const recommended = estimatedGas !== null ? (estimatedGas * BUFFER_BPS + 9999n) / 10000n : null;
  const gasLimit = input.gasLimit ?? recommended ?? 150_000n;
  const reserve = gasLimit * maxFeePerGas;
  if (estimatedGas === null)
    add({ id: 'gas-sizing', status: 'warn', title: 'Gas sizing', detail: `could not estimate gas; using ${gasLimit}` });
  else if (gasLimit < estimatedGas)
    add({ id: 'gas-sizing', status: 'fail', title: 'Gas sizing', detail: `gasLimit ${gasLimit} < estimate ${estimatedGas} — out of gas; an approved tx still burns quota`, fix: `Use gasLimit ${recommended}.` });
  else if (recommended !== null && gasLimit * 10000n > recommended * BLOAT_FACTOR_BPS) {
    const waste = (gasLimit - recommended) * maxFeePerGas;
    add({ id: 'gas-sizing', status: 'warn', title: 'Gas sizing', detail: `gasLimit ${gasLimit} is ${(Number((gasLimit * 100n) / recommended) / 100).toFixed(2)}× the recommended ${recommended} — over-reserves ${formatEther(waste)} PROS of quota per tx (refunds don't restore quota)`, fix: `Use gasLimit ${recommended} (estimate ${estimatedGas} + 20%).` });
  } else
    add({ id: 'gas-sizing', status: 'pass', title: 'Gas sizing', detail: `gasLimit ${gasLimit} (estimate ${estimatedGas}, ${estimateKind}); reserves ${formatEther(reserve)} PROS` });

  // 7. Sponsor decision — willPay as the sender, plus checkPayment's reason when the sponsor has one
  const ctx = { sender, nonce: BigInt(nonce), gasLimit, maxFeePerGas, priorityFee: tip, calls: [{ to: target, value, data: input.data }], payerData: input.payerData };
  let approved: boolean | null = null;
  if (code !== '0x') {
    const wp = await tryCall(p, sponsor, encodeWillPay(ctx), sender);
    approved = wp.ok ? (() => { try { return decodeWillPay(wp.ret); } catch { return false; } })() : false;
    let reason = wp.ok ? '' : ` (willPay reverted: ${revertReason(wp.err)})`;
    const cpData = quotaIface.encodeFunctionData('checkPayment', [[688689n, sender, BigInt(nonce), gasLimit, maxFeePerGas, tip,
      [[target, value, input.data]], input.payerData ?? '0x']]);
    const cp = await tryCall(p, sponsor, cpData);
    if (cp.ok) {
      try {
        const [d, , rem] = quotaIface.decodeFunctionResult('checkPayment', cp.ret);
        reason += ` — checkPayment: ${DECISIONS[Number(d)] ?? `decision ${d}`}, remaining ${formatEther(rem)} PROS`;
      } catch { /* sponsor has no checkPayment */ }
    }
    add(approved
      ? { id: 'sponsor-decision', status: 'pass', title: 'Sponsor decision', detail: `willPay → true${reason}` }
      : { id: 'sponsor-decision', status: 'fail', title: 'Sponsor decision', detail: `willPay → false${reason}. A declined 0x53 tx is still included and the SENDER pays its gas.`, fix: 'Do not send; get a budget / meet the sponsor policy first.' });

    // 8. Quota headroom (sponsors exposing remainingBudgetWei)
    const rb = await tryCall(p, sponsor, quotaIface.encodeFunctionData('remainingBudgetWei', [sender]));
    if (rb.ok && rb.ret.length >= 66) {
      const budget = BigInt(rb.ret);
      const calls = reserve > 0n ? budget / reserve : 0n;
      add(budget >= reserve
        ? { id: 'quota', status: calls < 3n ? 'warn' : 'pass', title: 'Quota headroom', detail: `budget ${formatEther(budget)} PROS covers ${calls} more call(s) at ${formatEther(reserve)} PROS each` }
        : { id: 'quota', status: 'fail', title: 'Quota headroom', detail: `budget ${formatEther(budget)} PROS < reserve ${formatEther(reserve)} PROS`, fix: 'Lower gasLimit/maxFeePerGas, or request a top-up.' });
    }
  }

  // 9. Target simulation — an approved call that reverts still burns quota and payer gas
  const sim = await (async () => {
    try { await p.call({ from: sender, to: target, data: input.data, value }); return null; } catch (e) { return e; }
  })();
  if (!sim)
    add({ id: 'target-sim', status: 'pass', title: 'Target call', detail: 'eth_call succeeds' });
  else
    add({
      id: 'target-sim', status: 'fail', title: 'Target call',
      detail: `reverts: ${revertReason(sim)}${approved ? ` — the sponsor WOULD approve, so this burns ${formatEther(reserve)} PROS of quota and the payer pays gasUsed for nothing` : ''}`,
      fix: 'Fix the call inputs; never send a sponsored tx whose target reverts.',
    });

  // 10. Node-native sponsored simulation: eth_call carrying payer/payerData runs willPay and then the call,
  //     exactly as the node would. A cross-check on checks 5–9 — disagreement means something we model is off.
  try {
    await p.send('eth_call', [{
      from: sender, to: target, data: input.data, value: toQuantity(value),
      gas: toQuantity(gasLimit), maxFeePerGas: toQuantity(maxFeePerGas), maxPriorityFeePerGas: toQuantity(tip),
      payer: sponsor, payerData: input.payerData ?? '0x',
    }, 'latest']);
    add(approved === false
      ? { id: 'node-sim', status: 'warn', title: 'Node simulation', detail: 'the node runs the sponsored call successfully, but willPay as the sender said false — sponsor logic differs from our model', fix: 'Trust neither blindly: run with --json and compare, or test with a tiny tx.' }
      : { id: 'node-sim', status: 'pass', title: 'Node simulation', detail: 'eth_call with payer/payerData (willPay + call, run by the node) succeeds — agrees with the checks above' });
  } catch (e) {
    const why = revertReason(e);
    const rejected = /errcode|TX_SPONSOR|TX_GAS_PAYER/i.test(why);
    const explained = approved === false || sim !== null || checks.some(c => c.status === 'fail');
    add(rejected
      ? { id: 'node-sim', status: 'fail', title: 'Node simulation', detail: `the node refuses it: ${why}`, fix: 'Fix the rejection above before signing.' }
      : explained
        ? { id: 'node-sim', status: 'info', title: 'Node simulation', detail: `the node's sponsored eth_call fails too (${why}) — agrees with the failures above` }
        : { id: 'node-sim', status: 'warn', title: 'Node simulation', detail: `every individual check passed, but the node's sponsored eth_call fails: ${why}`, fix: 'Something outside our model fails (payer-side state, gas): do not send until it passes.' });
  }

  // 11. Parallel safety (Lanes): footprint vs peers and/or real txs through this sponsor
  let lanes: Report | null = null;
  if (code !== '0x') {
    const opts = { sponsor, calls: [{ to: target, value, data: input.data }], gasLimit, maxFeePerGas };
    const fps: Footprint[] = [await footprint(p, sender, opts)];
    for (const peer of input.peers ?? []) fps.push(await footprint(p, peer, opts));
    const evidence: WriteEvidence[] = [];
    // Local opcode trace of the sender's willPay: kit policy rules + the exact write set.
    if (input.trace !== false) {
      try {
        const t = await traceWillPay(p, { sponsor, sender, data: encodeWillPay(ctx), gasPrice: maxFeePerGas });
        if (!t.matchesNode) add({ id: 'policy', status: 'info', title: 'Sponsor policy', detail: 'local willPay trace diverged from the node: policy rules not checked' });
        else {
          evidence.push(traceEvidence(t));
          const nd = [...new Set(t.nondeterministic.filter(o => NONDETERMINISTIC[o.op] === 'fail').map(o => o.op))];
          const ext = [...new Set(t.externalCalls.filter(c => c.from === sponsor.toLowerCase() && c.op !== 'DELEGATECALL' && !c.precompile && c.to !== sponsor.toLowerCase()).map(c => c.to))];
          add(nd.length || ext.length
            ? { id: 'policy', status: 'warn', title: 'Sponsor policy', detail: `willPay ${[nd.length ? `reads ${nd.join('/')}` : '', ext.length ? `calls ${ext.length} other contract(s)` : ''].filter(Boolean).join(' and ')}: nondeterministic, the decision at execution can differ from this preview`, fix: 'Run `pharos-lanes audit` and prefer a sponsor that passes it.' }
            : { id: 'policy', status: 'pass', title: 'Sponsor policy', detail: `willPay trace: deterministic, no external calls, ${t.writes.length} SSTORE / ${t.reads.length} SLOAD (${t.steps} opcodes, matches the node)` });
        }
      } catch (e) { add({ id: 'policy', status: 'info', title: 'Sponsor policy', detail: `local willPay trace failed: ${errText(e)}` }); }
    }
    for (const h of input.txEvidence ?? []) { try { const e = await writeEvidence(p, h); if (e) evidence.push(e); } catch { /* skip */ } }
    const n = input.history ?? 3;
    if (n > 0) {
      const cands = (await recentSponsoredTxs(p, sponsor, HISTORY_LOOKBACK_BLOCKS, n * 4)).filter(h => !(input.txEvidence ?? []).includes(h));
      let ok = 0;
      for (const h of cands) { if (ok >= n) break; try { const e = await writeEvidence(p, h); if (e) { evidence.push(e); ok++; } } catch { /* skip */ } }
    }
    // Senders seen in real txs act as peers too: their touched slots are part of the sponsor's shared state.
    const known = new Set([sender, ...(input.peers ?? [])].map(a => a.toLowerCase()));
    for (const e of evidence) if (!known.has(e.sender.toLowerCase()) && known.add(e.sender.toLowerCase()))
      fps.push({ sender: getAddress(e.sender), approved: true, sponsorSlots: [...e.written, ...e.unchanged], targetSlots: [] });
    lanes = analyze(fps, evidence);
    const mine = lanes.conflicts.filter(c => c.a === sender || c.b === sender);
    const proven = mine.filter(c => c.proven);
    const peersN = fps.length - 1;
    if (peersN === 0)
      add({ id: 'parallel', status: 'info', title: 'Parallel safety', detail: 'no peers or real txs to compare against — pass --peers or --history' });
    else if (proven.length)
      add({ id: 'parallel', status: 'warn', title: 'Parallel safety', detail: `SERIALIZED: shares a written slot with ${proven.length} of ${peersN} peer(s) — all txs through this sponsor run one after another`, fix: 'Sponsor policy should shard state by sender (mapping) or meter off-chain via events.' });
    else if (mine.length)
      add({ id: 'parallel', status: 'warn', title: 'Parallel safety', detail: `AT RISK: shares ${mine[0].slots.length} slot(s) with peers that are not proven read-only` });
    else
      add({ id: 'parallel', status: 'pass', title: 'Parallel safety', detail: `PARALLEL-SAFE against ${peersN} peer(s) (${evidence.length} tx(s) of write evidence)` });
  }

  const verdict = checks.some(c => c.status === 'fail') ? 'BLOCK' : checks.some(c => c.status === 'warn') ? 'WARN' : 'GO';
  return {
    verdict, sender, sponsor, block: block.number,
    plan: {
      gasLimit: gasLimit.toString(), estimatedGas: estimatedGas?.toString() ?? null, recommendedGasLimit: recommended?.toString() ?? null,
      maxFeePerGas: maxFeePerGas.toString(), reserveWei: reserve.toString(), reservePros: formatEther(reserve),
    },
    checks, lanes,
  };
}

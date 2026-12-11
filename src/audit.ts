import { JsonRpcProvider, getAddress } from 'ethers';
import { encodeWillPay, Call } from './sponsor.js';
import { traceWillPay, WillPayTrace, NONDETERMINISTIC } from './trace.js';
import type { SlotKey } from './footprint.js';

/**
 * Sponsor policy audit: every rule in the starter kit's docs/SPONSOR_POLICY_NOTES.md, checked against an
 * opcode trace of the deployed willPay (see trace.ts), never against source code or claims.
 */

export type AuditStatus = 'pass' | 'warn' | 'fail' | 'info';
export interface AuditCheck {
  id: string;
  status: AuditStatus;
  /** The rule, quoted/paraphrased from SPONSOR_POLICY_NOTES.md. */
  rule: string;
  detail: string;
  fix?: string;
}

export interface AuditInput {
  sponsor: string;
  /** Senders to trace. Two or more lets the write-set check PROVE a shared write. */
  senders: string[];
  calls: Call[];
  gasLimit: bigint;
  maxFeePerGas: bigint;
  payerData?: string;
}

export interface AuditResult {
  verdict: 'PASS' | 'WARN' | 'FAIL';
  sponsor: string;
  block: number;
  checks: AuditCheck[];
  traces: WillPayTrace[];
  /** Slots written by the willPay of 2+ different senders: these serialize the sponsor. */
  sharedWrites: SlotKey[];
}

/** A slot below 2^64 is a plain state variable (slot 0, 1, …); mapping/array slots are keccak hashes. */
export const looksGlobal = (k: SlotKey) => BigInt(k.split(':')[1]) < 1n << 64n;
const PROBE_VICTIM = '0x000000000000000000000000000000000000dEaD';
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const shortSlot = (k: string) => { const s = k.split(':')[1]; const n = BigInt(s); return n < 1n << 64n ? `slot ${n}` : `${s.slice(0, 8)}…${s.slice(-4)}`; };

export async function audit(p: JsonRpcProvider, input: AuditInput): Promise<AuditResult> {
  const sponsor = getAddress(input.sponsor);
  const senders = [...new Set(input.senders.map(s => getAddress(s)))];
  if (!senders.length) throw new Error('audit needs at least one sender');
  if ((await p.getCode(sponsor)) === '0x') throw new Error(`${sponsor} has no code — audit applies to contract payers`);

  const ctxFor = async (sender: string, over: Partial<{ ctxSender: string; gasLimit: bigint; calls: Call[] }> = {}) => {
    const nonce = BigInt(await p.getTransactionCount(sender));
    return encodeWillPay({
      sender: over.ctxSender ?? sender, nonce, gasLimit: over.gasLimit ?? input.gasLimit, maxFeePerGas: input.maxFeePerGas,
      calls: over.calls ?? input.calls, payerData: input.payerData,
    });
  };
  const trace = async (sender: string, over?: Parameters<typeof ctxFor>[1]) =>
    traceWillPay(p, { sponsor, sender, data: await ctxFor(sender, over), gasPrice: input.maxFeePerGas });

  const traces: WillPayTrace[] = [];
  for (const s of senders) traces.push(await trace(s));
  const checks: AuditCheck[] = [];
  const add = (c: AuditCheck) => checks.push(c);
  const good = traces.filter(t => t.matchesNode);
  const approvedT = good.filter(t => t.approved);

  // 0. Trace fidelity — nothing below is concluded from a trace the node disagrees with.
  const bad = traces.filter(t => !t.matchesNode);
  add(bad.length
    ? { id: 'trace-fidelity', status: 'warn', rule: 'Local trace must reproduce the node’s eth_call exactly', detail: `diverged for ${bad.map(t => short(t.sender)).join(', ')} (local ${bad[0].reverted ? 'revert' : bad[0].returnData.slice(0, 18)} vs node ${bad[0].node.returnData?.slice(0, 18) ?? bad[0].node.error}) — rules below ignore those traces`, fix: 'Usually state the access list did not cover (e.g. a precompile or chain-specific system contract).' }
    : { id: 'trace-fidelity', status: 'pass', rule: 'Local trace must reproduce the node’s eth_call exactly', detail: `${traces.length}/${traces.length} local traces return exactly what the node returns (${traces.map(t => `${short(t.sender)} ${t.approved ? 'approved' : 'declined'}, ${t.steps} steps`).join('; ')})` });

  // 1. Identity: decline when ctx.sender != msg.sender.
  {
    const s = senders[0];
    const victim = senders[1] ?? PROBE_VICTIM;
    const t = await trace(s, { ctxSender: victim });
    add(t.approved
      ? { id: 'identity', status: 'fail', rule: 'Trust msg.sender: decline when ctx.sender != msg.sender', detail: `willPay called by ${short(s)} describing ${short(victim)} as ctx.sender → APPROVED. Anyone can describe someone else's tx.`, fix: 'Add `if (ctx.sender != msg.sender) return false;` first.' }
      : { id: 'identity', status: 'pass', rule: 'Trust msg.sender: decline when ctx.sender != msg.sender', detail: `spoof probe: ${short(s)} describing ${short(victim)} → declined${t.reverted ? ' (revert)' : ' (false)'}` });
  }

  // 2. Canonical true.
  if (!approvedT.length)
    add({ id: 'canonical-true', status: 'info', rule: 'Return canonical true (exactly 32 bytes ending in 0x01)', detail: 'no traced sender was approved — pass a sender the sponsor accepts to test the approval path' });
  else {
    const nonCanon = good.filter(t => !t.reverted && !t.approved && t.returnData !== '0x' && BigInt(t.returnData) !== 0n);
    add(nonCanon.length
      ? { id: 'canonical-true', status: 'fail', rule: 'Return canonical true (exactly 32 bytes ending in 0x01)', detail: `${short(nonCanon[0].sender)} got ${nonCanon[0].returnData.slice(0, 20)}… — Pharos counts that as a DECLINE`, fix: 'Use a plain Solidity `return true`.' }
      : { id: 'canonical-true', status: 'pass', rule: 'Return canonical true (exactly 32 bytes ending in 0x01)', detail: `approval returns exactly 0x…01 (${approvedT.length} trace${approvedT.length > 1 ? 's' : ''})` });
  }

  // 3. Determinism: no clock / block reads.
  {
    const ops = new Map<string, string[]>();
    for (const t of good) for (const o of t.nondeterministic) ops.set(o.op, [...new Set([...(ops.get(o.op) ?? []), `pc ${o.pc}${o.address !== sponsor.toLowerCase() ? ` in ${short(o.address)}` : ''}`])]);
    const fails = [...ops].filter(([op]) => NONDETERMINISTIC[op] === 'fail');
    const warns = [...ops].filter(([op]) => NONDETERMINISTIC[op] === 'warn');
    const list = (xs: [string, string[]][]) => xs.map(([op, at]) => `${op} (${at.join(', ')})`).join(', ');
    const clocked = good.filter(t => t.clock);
    const effect = !clocked.length ? '' : clocked.some(t => t.clock!.decisionChanged)
      ? ` Replayed 1 day later the DECISION flips for ${clocked.filter(t => t.clock!.decisionChanged).map(t => short(t.sender)).join(', ')}.`
      : clocked.some(t => t.clock!.writeSetChanged)
        ? ' Replayed 1 day later, willPay writes DIFFERENT slots (time-bucketed state): a preview can disagree with execution at the bucket boundary.'
        : clocked.some(t => t.clock!.valuesChanged.length)
          ? ` Replayed 1 day later: same decision, but willPay writes DIFFERENT VALUES to ${shortSlot(clocked.find(t => t.clock!.valuesChanged.length)!.clock!.valuesChanged[0])} (a time window resets the counter): quota accounting depends on which block includes the tx.`
          : ' Replayed 1 day later: same decision, slots and values (the read has no visible effect on these inputs).';
    add(fails.length
      ? { id: 'deterministic', status: 'fail', rule: 'Stay deterministic: no block.timestamp, block.number or blockhash', detail: `willPay executes ${list(fails)}: nodes can reach different decisions, users get unexpected failed receipts.${effect}`, fix: 'Move time windows off-chain (payerData signed by your service) or drop them.' }
      : warns.length
        ? { id: 'deterministic', status: 'warn', rule: 'Stay deterministic: no block.timestamp, block.number or blockhash', detail: `no clock reads, but willPay reads ${list(warns)} (block-dependent)` }
        : { id: 'deterministic', status: 'pass', rule: 'Stay deterministic: no block.timestamp, block.number or blockhash', detail: `no TIMESTAMP / NUMBER / BLOCKHASH / PREVRANDAO / COINBASE executed (${good.reduce((n, t) => n + t.steps, 0)} opcodes traced)` });
  }

  // 4. No external calls.
  {
    // Only calls made by the sponsor's own frame count (nested calls inside a callee are that callee's business).
    // DELEGATECALL runs other code in the sponsor's OWN storage: a proxy → implementation, not an external read.
    const own = good.flatMap(t => t.externalCalls).filter(c => c.from === sponsor.toLowerCase() && !c.precompile && c.to !== sponsor.toLowerCase());
    const ext = own.filter(c => c.op !== 'DELEGATECALL');
    const impl = [...new Set(own.filter(c => c.op === 'DELEGATECALL').map(c => short(c.to)))];
    const pre = good.flatMap(t => t.externalCalls).filter(c => c.precompile);
    const targets = [...new Set(ext.map(c => `${c.op} ${short(c.to)}`))];
    const notes = [impl.length ? `proxy: DELEGATECALL to implementation ${impl.join(', ')} runs in the sponsor's own storage` : '', pre.length ? `${pre.length} precompile call(s), deterministic` : ''].filter(Boolean).join('; ');
    add(ext.length
      ? { id: 'external-calls', status: 'fail', rule: 'Don’t make external calls from willPay', detail: `willPay makes ${targets.join(', ')}: the decision depends on another contract's state${notes ? ` (${notes})` : ''}`, fix: 'Cache what you need in the sponsor’s own storage (admin-updated), or pass it in payerData.' }
      : { id: 'external-calls', status: 'pass', rule: 'Don’t make external calls from willPay', detail: `no calls to other contracts${notes ? ` (${notes})` : ''}` });
  }

  // 5. Write set: don't serialise your payer.
  const writersBySlot = new Map<SlotKey, Set<string>>();
  for (const t of good) for (const w of t.writes) { if (!writersBySlot.has(w.slot)) writersBySlot.set(w.slot, new Set()); writersBySlot.get(w.slot)!.add(t.sender); }
  const sharedWrites = [...writersBySlot].filter(([, s]) => s.size > 1).map(([k]) => k);
  {
    const globalSingle = [...writersBySlot].filter(([k, s]) => s.size === 1 && looksGlobal(k)).map(([k]) => k);
    const writers = good.filter(t => t.writes.length).length;
    const rule = 'Don’t serialise your payer: no slot written by every sponsored tx';
    if (sharedWrites.length)
      add({ id: 'write-set', status: 'fail', rule, detail: `${sharedWrites.map(shortSlot).join(', ')} written by the willPay of ${writersBySlot.get(sharedWrites[0])!.size} different senders — PROVEN by execution: every sponsored tx through this payer runs one after another`, fix: 'Per-sender mapping, events for metering, or buckets[uint160(msg.sender) % N].' });
    else if (globalSingle.length)
      add({ id: 'write-set', status: 'warn', rule, detail: `${globalSingle.map(shortSlot).join(', ')} is a plain state variable written by willPay (only one sender reached it, so not yet proven shared)`, fix: 'Trace a second approved sender (--senders) to prove or rule out the conflict.' });
    else if (!writersBySlot.size)
      add({ id: 'write-set', status: 'pass', rule, detail: 'willPay writes nothing on the traced paths — empty write set' });
    else
      add({ id: 'write-set', status: 'pass', rule, detail: `every written slot is per-sender (${[...writersBySlot.keys()].length} slot(s) across ${writers} sender(s), none shared)` });
    const declinedWrites = good.filter(t => !t.approved && t.writes.length);
    if (declinedWrites.length)
      add({ id: 'decline-writes', status: 'info', rule: 'A declined call still leaves its slots in the write set', detail: `${short(declinedWrites[0].sender)} is declined but willPay still SSTOREs ${declinedWrites[0].writes.map(w => shortSlot(w.slot)).join(', ')} — rolled back, yet joins the write set` });
  }

  // 6. view
  add(writersBySlot.size
    ? { id: 'view', status: 'info', rule: 'Make willPay view if the policy doesn’t need to record anything', detail: `willPay records state (${good.reduce((n, t) => n + t.writes.length, 0)} SSTORE(s) traced) — fine when it is per-sender quota` }
    : { id: 'view', status: 'pass', rule: 'Make willPay view if the policy doesn’t need to record anything', detail: 'no SSTORE on any traced path' });

  // 7. Gas cap + value: probes with an approved sender.
  if (approvedT.length) {
    const s = approvedT[0].sender;
    const big = await trace(s, { gasLimit: 30_000_000n });
    add(big.approved
      ? { id: 'gas-cap', status: 'warn', rule: 'Cap ctx.gasLimit: quota is reserved at gasLimit × maxFeePerGas', detail: `gasLimit 30,000,000 is APPROVED — an inflated gasLimit reserves and burns quota (refunds don't restore it)`, fix: 'Decline when ctx.gasLimit exceeds what your target needs (+20%).' }
      : { id: 'gas-cap', status: 'pass', rule: 'Cap ctx.gasLimit: quota is reserved at gasLimit × maxFeePerGas', detail: 'gasLimit 30,000,000 → declined' });
    if (input.calls.length) {
      const val = await trace(s, { calls: input.calls.map((c, i) => (i === 0 ? { ...c, value: 1n } : c)) });
      add(val.approved
        ? { id: 'value', status: 'warn', rule: 'Baseline protection: decline value-bearing calls', detail: 'a call carrying value 1 wei is APPROVED', fix: 'Decline when ctx.calls[i].value != 0 unless you mean to sponsor transfers.' }
        : { id: 'value', status: 'pass', rule: 'Baseline protection: decline value-bearing calls', detail: 'a call carrying value 1 wei → declined' });
    }
  } else add({ id: 'gas-cap', status: 'info', rule: 'Cap ctx.gasLimit: quota is reserved at gasLimit × maxFeePerGas', detail: 'needs an approved sender to probe' });

  // 8. Metering via events (informational).
  const logs = good.reduce((n, t) => n + t.logs, 0);
  add({ id: 'events', status: 'info', rule: 'Events for metering: events don’t join the write set', detail: logs ? `willPay emits ${logs} event(s) across ${good.length} trace(s)` : 'willPay emits no events' });

  const verdict = checks.some(c => c.status === 'fail') ? 'FAIL' : checks.some(c => c.status === 'warn') ? 'WARN' : 'PASS';
  return { verdict, sponsor, block: traces[0].block, checks, traces, sharedWrites };
}

/** Trace-derived write evidence for analyze(): exact SSTORE/SLOAD sets, including same-value rewrites. */
export function traceEvidence(t: WillPayTrace) {
  const written = [...new Set(t.writes.map(w => w.slot))];
  return { tx: `trace:${t.sender}`, block: t.block, sender: t.sender, written, unchanged: t.reads.filter(r => !written.includes(r)), kind: 'trace' as const };
}


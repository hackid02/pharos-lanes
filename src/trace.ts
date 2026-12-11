import { JsonRpcProvider, toBeHex, getAddress } from 'ethers';
import { createEVM } from '@ethereumjs/evm';
import type { InterpreterStep } from '@ethereumjs/evm';
import { createCustomCommon, Mainnet, Hardfork } from '@ethereumjs/common';
import { SimpleStateManager } from '@ethereumjs/statemanager';
import { Account, createAddressFromString, hexToBytes, bytesToHex, setLengthLeft, bigIntToBytes } from '@ethereumjs/util';
import { slotKey, SlotKey } from './footprint.js';
import { CHAIN_ID } from './sponsor.js';

/**
 * Opcode-level trace of a sponsor's willPay, without debug_traceCall (blocked on the public RPC).
 *
 * 1. Ask the node for the exact state willPay touches: eth_createAccessList (accounts + slots).
 * 2. Fetch that state (code, balance, nonce, storage) at the same block.
 * 3. Run willPay in a local EVM (ethereumjs, Cancun) with an opcode hook.
 * 4. Cross-check: the local return data must equal the node's own eth_call. If it doesn't, the trace is
 *    reported as diverged and nothing is concluded from it.
 *
 * What the hook records maps 1:1 to the kit's SPONSOR_POLICY_NOTES: clock/block reads (nondeterminism),
 * external calls, every SSTORE (the write set, including same-value rewrites and writes that a decline
 * rolls back, which still join the write set) and every SLOAD.
 */

/** Opcodes whose result differs between nodes / blocks. The kit names the first three explicitly. */
export const NONDETERMINISTIC: Record<string, 'fail' | 'warn'> = {
  TIMESTAMP: 'fail', NUMBER: 'fail', BLOCKHASH: 'fail',
  PREVRANDAO: 'fail', DIFFICULTY: 'fail', COINBASE: 'fail',
  BASEFEE: 'warn', GASLIMIT: 'warn', BLOBBASEFEE: 'warn', BLOBHASH: 'warn',
};
const CALLS = new Set(['CALL', 'STATICCALL', 'DELEGATECALL', 'CALLCODE']);
/** Ethereum precompiles 0x01–0x11 (Cancun + BLS). Pure functions: calling them is deterministic. */
export const isPrecompile = (a: string) => { const n = BigInt(a); return n >= 1n && n <= 0x11n; };

export interface TraceOp { op: string; pc: number; address: string; depth: number }
export interface TraceCall { op: string; from: string; to: string; depth: number; precompile: boolean }
export interface TraceWrite { slot: SlotKey; value: string; depth: number }

export interface WillPayTrace {
  sender: string;
  sponsor: string;
  block: number;
  /** Local EVM result. */
  returnData: string;
  reverted: boolean;
  error?: string;
  /** Exactly 32 bytes ending in 0x01 — anything else is a decline on Pharos. */
  approved: boolean;
  /** What the node's eth_call returned (or its revert). */
  node: { returnData: string | null; error?: string };
  /** Local result == node result. If false, nothing in this trace should be trusted. */
  matchesNode: boolean;
  gasUsed: string;
  steps: number;
  nondeterministic: TraceOp[];
  externalCalls: TraceCall[];
  writes: TraceWrite[];
  reads: SlotKey[];
  transientWrites: number;
  logs: number;
  creates: TraceOp[];
  /**
   * Only when willPay reads the clock/block: the same call replayed locally one day later
   * (+86,400 s, +86,400 blocks). Shows whether the read changes the decision or the write set.
   */
  clock?: { shiftSeconds: number; approved: boolean; decisionChanged: boolean; writeSetChanged: boolean; valuesChanged: SlotKey[]; writes: SlotKey[] };
}

export interface BlockContext { number: bigint; timestamp: bigint; coinbase: string; prevRandao: string; gasLimit: bigint; baseFeePerGas: bigint }

/** Pre-loaded state for an offline trace (tests) — or fetched from RPC by traceWillPay. */
export interface TraceState {
  accounts: { address: string; code: string; balance: bigint; nonce: bigint; storage: Record<string, string> }[];
  block: BlockContext;
}

const CANONICAL_TRUE = '0x' + '0'.repeat(63) + '1';

export interface LocalTraceResult {
  nondeterministic: TraceOp[]; externalCalls: TraceCall[]; writes: TraceWrite[]; reads: SlotKey[];
  transientWrites: number; logs: number; creates: TraceOp[]; steps: number;
  returnData: string; reverted: boolean; error?: string; gasUsed: bigint;
}

/** Run willPay (or any call) locally against the given state with the opcode hook. */
export async function traceLocal(state: TraceState, call: { from: string; to: string; data: string; gasLimit?: bigint; gasPrice?: bigint }): Promise<LocalTraceResult> {
  const common = createCustomCommon({ chainId: Number(CHAIN_ID) }, Mainnet, { hardfork: Hardfork.Cancun });
  const sm = new SimpleStateManager({ common });
  for (const a of state.accounts) {
    const addr = createAddressFromString(getAddress(a.address));
    await sm.putAccount(addr, new Account(a.nonce, a.balance));
    if (a.code && a.code !== '0x') await sm.putCode(addr, hexToBytes(a.code as `0x${string}`));
    for (const [k, v] of Object.entries(a.storage))
      if (BigInt(v) !== 0n) await sm.putStorage(addr, setLengthLeft(hexToBytes(toBeHex(BigInt(k), 32) as `0x${string}`), 32), bigIntToBytes(BigInt(v)));
  }
  const evm = await createEVM({ common, stateManager: sm });

  const out = { nondeterministic: [] as TraceOp[], externalCalls: [] as TraceCall[], writes: [] as TraceWrite[], reads: [] as SlotKey[], transientWrites: 0, logs: 0, creates: [] as TraceOp[], steps: 0 };
  const seenOp = new Set<string>();
  evm.events!.on('step', (s: InterpreterStep, resolve?: (r?: any) => void) => {
    out.steps++;
    const op = s.opcode.name;
    const here = s.address.toString().toLowerCase();
    const top = (i: number) => s.stack[s.stack.length - 1 - i];
    if (op in NONDETERMINISTIC) {
      const k = `${op}:${here}:${s.pc}`;
      if (!seenOp.has(k)) { seenOp.add(k); out.nondeterministic.push({ op, pc: s.pc, address: here, depth: s.depth }); }
    } else if (CALLS.has(op)) {
      const to = getAddress(toBeHex(top(1) & ((1n << 160n) - 1n), 20)).toLowerCase();
      out.externalCalls.push({ op, from: here, to, depth: s.depth, precompile: isPrecompile(to) });
    } else if (op === 'SSTORE') {
      out.writes.push({ slot: slotKey(here, toBeHex(top(0), 32)), value: toBeHex(top(1), 32), depth: s.depth });
    } else if (op === 'SLOAD') {
      out.reads.push(slotKey(here, toBeHex(top(0), 32)));
    } else if (op === 'TSTORE') out.transientWrites++;
    else if (op.startsWith('LOG')) out.logs++;
    else if (op === 'CREATE' || op === 'CREATE2' || op === 'SELFDESTRUCT') out.creates.push({ op, pc: s.pc, address: here, depth: s.depth });
    resolve?.();
  });

  const b = state.block;
  const res = await evm.runCall({
    caller: createAddressFromString(getAddress(call.from)),
    origin: createAddressFromString(getAddress(call.from)),
    to: createAddressFromString(getAddress(call.to)),
    data: hexToBytes(call.data as `0x${string}`),
    gasLimit: call.gasLimit ?? 1_000_000n,
    gasPrice: call.gasPrice ?? b.baseFeePerGas,
    block: {
      header: {
        number: b.number, timestamp: b.timestamp, coinbase: createAddressFromString(getAddress(b.coinbase)),
        difficulty: 0n, prevRandao: setLengthLeft(hexToBytes(b.prevRandao as `0x${string}`), 32), gasLimit: b.gasLimit,
        baseFeePerGas: b.baseFeePerGas, getBlobGasPrice: () => 1n,
      },
    },
  });
  const ex = res.execResult;
  return {
    ...out,
    reads: [...new Set(out.reads)],
    returnData: bytesToHex(ex.returnValue),
    reverted: ex.exceptionError !== undefined,
    error: ex.exceptionError ? String(ex.exceptionError.error) : undefined,
    gasUsed: ex.executionGasUsed,
  };
}

/** Fetch the state willPay touches (via the node's access list) at `block`. */
export async function fetchTraceState(p: JsonRpcProvider, call: { from: string; to: string; data: string }, blockTag: number | 'latest' = 'latest'): Promise<TraceState & { blockNumber: number }> {
  const blk = await p.send('eth_getBlockByNumber', [typeof blockTag === 'number' ? toBeHex(blockTag) : blockTag, false]);
  const tag = blk.number as string;
  const al = await p.send('eth_createAccessList', [{ from: call.from, to: call.to, data: call.data, gas: toBeHex(1_000_000) }, tag]);
  const want = new Map<string, Set<string>>();
  const add = (a: string, k?: string) => { const x = a.toLowerCase(); if (!want.has(x)) want.set(x, new Set()); if (k) want.get(x)!.add(toBeHex(BigInt(k), 32)); };
  add(call.from); add(call.to); if (blk.miner) add(blk.miner);
  for (const e of al.accessList ?? []) { add(e.address); for (const k of e.storageKeys ?? []) add(e.address, k); }

  const accounts: TraceState['accounts'] = [];
  for (const [address, keys] of want) {
    const [code, balance, nonce] = await Promise.all([p.getCode(address, tag), p.getBalance(address, tag), p.getTransactionCount(address, tag)]);
    const storage: Record<string, string> = {};
    for (const k of keys) storage[k] = await p.getStorage(address, k, tag);
    accounts.push({ address, code, balance, nonce: BigInt(nonce), storage });
  }
  return {
    accounts, blockNumber: Number(tag),
    block: {
      number: BigInt(tag), timestamp: BigInt(blk.timestamp), coinbase: blk.miner ?? '0x' + '0'.repeat(40),
      prevRandao: blk.mixHash ?? blk.prevRandao ?? '0x' + '0'.repeat(64), gasLimit: BigInt(blk.gasLimit), baseFeePerGas: BigInt(blk.baseFeePerGas ?? 0),
    },
  };
}

const lastValue = (ws: TraceWrite[]) => new Map(ws.map(w => [w.slot, w.value] as const));

/** Trace willPay(ctx) as the node would call it: msg.sender = sender, to = sponsor. */
export async function traceWillPay(p: JsonRpcProvider, o: { sponsor: string; sender: string; data: string; gasPrice?: bigint; block?: number | 'latest' }): Promise<WillPayTrace> {
  const sender = getAddress(o.sender), sponsor = getAddress(o.sponsor);
  const call = { from: sender, to: sponsor, data: o.data };
  const st = await fetchTraceState(p, call, o.block ?? 'latest');
  const node: WillPayTrace['node'] = { returnData: null };
  try { node.returnData = await p.call({ ...call, blockTag: st.blockNumber }); } catch (e: any) { node.error = e?.shortMessage || e?.message || String(e); }
  const t = await traceLocal(st, { ...call, gasPrice: o.gasPrice });
  let clock: WillPayTrace['clock'];
  if (t.nondeterministic.length) {
    const DAY = 86_400n;
    const later = await traceLocal({ ...st, block: { ...st.block, timestamp: st.block.timestamp + DAY, number: st.block.number + DAY } }, { ...call, gasPrice: o.gasPrice });
    const w0 = [...new Set(t.writes.map(w => w.slot))].sort(), w1 = [...new Set(later.writes.map(w => w.slot))].sort();
    const approvedLater = !later.reverted && later.returnData.toLowerCase() === CANONICAL_TRUE;
    clock = {
      shiftSeconds: Number(DAY), approved: approvedLater,
      decisionChanged: approvedLater !== (!t.reverted && t.returnData.toLowerCase() === CANONICAL_TRUE),
      writeSetChanged: w0.join() !== w1.join(), writes: w1 as SlotKey[],
      // Same slot, different value written (e.g. a per-sender daily counter that resets).
      valuesChanged: [...lastValue(later.writes)].filter(([k, v]) => lastValue(t.writes).has(k) && lastValue(t.writes).get(k) !== v).map(([k]) => k),
    };
  }
  const matchesNode = node.returnData !== null ? (!t.reverted && t.returnData.toLowerCase() === node.returnData.toLowerCase()) : t.reverted;
  return {
    sender, sponsor, block: st.blockNumber,
    returnData: t.returnData, reverted: t.reverted, error: t.error,
    approved: !t.reverted && t.returnData.toLowerCase() === CANONICAL_TRUE,
    node, matchesNode, gasUsed: t.gasUsed.toString(), steps: t.steps,
    nondeterministic: t.nondeterministic, externalCalls: t.externalCalls, writes: t.writes, reads: t.reads,
    transientWrites: t.transientWrites, logs: t.logs, creates: t.creates, clock,
  };
}

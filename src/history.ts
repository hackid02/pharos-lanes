import { JsonRpcProvider } from 'ethers';
import { footprint, accessList, SlotKey } from './footprint.js';

/** How far back to search sponsor logs for real txs (public RPC caps getLogs at 1000 blocks per call). */
export const HISTORY_LOOKBACK_BLOCKS = 100_000;

export interface WriteEvidence {
  tx: string;
  block: number;
  sender: string;
  /** Slots whose value changed between block N-1 and N. */
  written: SlotKey[];
  /** Slots that were touched but unchanged (read, or rewritten with the same value). */
  unchanged: SlotKey[];
  /** 'tx' (default) = storage diff around a mined tx; 'trace' = SSTORE/SLOAD set from a local willPay trace. */
  kind?: 'tx' | 'trace';
}

/**
 * Find recent txs that this sponsor actually paid for: they emitted a sponsor event (e.g. QuotaReserved)
 * AND are 0x53 txs naming the sponsor as payer. The type check matters: admin calls (budget grants, top-ups)
 * also emit sponsor events and write many senders' slots at once. Treating the admin as a "peer sender"
 * would report a false conflict.
 */
export async function recentSponsoredTxs(p: JsonRpcProvider, sponsor: string, lookback: number, max: number): Promise<string[]> {
  const head = await p.getBlockNumber();
  const seen = new Set<string>();
  const kept: string[] = [];
  const want = sponsor.toLowerCase();
  // Public RPC caps getLogs at 1000 blocks.
  for (let to = head; to > head - lookback && kept.length < max; to -= 1000) {
    const logs = await p.getLogs({ address: sponsor, fromBlock: Math.max(0, to - 999), toBlock: to });
    for (const l of logs.reverse()) {
      if (seen.has(l.transactionHash)) continue;
      seen.add(l.transactionHash);
      const tx = await p.send('eth_getTransactionByHash', [l.transactionHash]);
      if (tx && Number(tx.type) === 0x53 && tx.payer?.toLowerCase() === want) kept.push(l.transactionHash);
      if (kept.length >= max) break;
    }
  }
  return kept;
}

/**
 * Replay the footprint of a real tx at the state just before its block, then diff each touched
 * slot between N-1 and N. A changed value proves a write. (Same-value rewrites can't be seen
 * this way and are reported as "unchanged".)
 */
export async function writeEvidence(p: JsonRpcProvider, txHash: string): Promise<WriteEvidence | null> {
  const tx = await p.send('eth_getTransactionByHash', [txHash]);
  if (!tx || !tx.blockNumber || !tx.to) return null;
  const n = Number(tx.blockNumber);
  let slots: SlotKey[];
  if (tx.payer) {
    // Sponsored (0x53) tx: replay both the sponsor frame and the target call.
    const fp = await footprint(p, tx.from, {
      sponsor: tx.payer,
      calls: [{ to: tx.to, value: BigInt(tx.value), data: tx.input }],
      gasLimit: BigInt(tx.gas),
      maxFeePerGas: BigInt(tx.maxFeePerGas ?? tx.gasPrice),
      block: n - 1,
    });
    slots = [...fp.sponsorSlots, ...fp.targetSlots];
  } else {
    // Plain tx (e.g. a direct self-paid willPay call): replay the tx itself.
    slots = (await accessList(p, { from: tx.from, to: tx.to, data: tx.input }, n - 1)).slots;
  }
  slots = [...new Set(slots)];
  const written: SlotKey[] = [];
  const unchanged: SlotKey[] = [];
  for (const k of slots) {
    const [addr, slot] = k.split(':');
    const [a, b] = await Promise.all([p.getStorage(addr, slot, n - 1), p.getStorage(addr, slot, n)]);
    (a !== b ? written : unchanged).push(k);
  }
  return { tx: txHash, block: n, sender: tx.from, written, unchanged };
}

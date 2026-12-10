import { JsonRpcProvider, toBeHex, getAddress } from 'ethers';
import { encodeWillPay, decodeWillPay, Call } from './sponsor.js';

/** A storage location: contract + slot, both lowercase hex. */
export type SlotKey = `${string}:${string}`;
export const slotKey = (addr: string, slot: string): SlotKey =>
  `${addr.toLowerCase()}:${toBeHex(BigInt(slot), 32)}`;

export interface Footprint {
  sender: string;
  /** Result of willPay when called as the sender (what the node would see). */
  approved: boolean | null;
  approveError?: string;
  /** Slots touched by the sponsor's willPay. */
  sponsorSlots: SlotKey[];
  /** Slots touched by the target call itself (if a target was given). */
  targetSlots: SlotKey[];
  targetError?: string;
}

export async function accessList(p: JsonRpcProvider, tx: { from: string; to: string; data: string }, block: string | number = 'latest') {
  const r = await p.send('eth_createAccessList', [
    { from: tx.from, to: tx.to, data: tx.data, gas: toBeHex(1_000_000) },
    typeof block === 'number' ? toBeHex(block) : block,
  ]);
  const slots: SlotKey[] = [];
  for (const e of r.accessList ?? []) for (const s of e.storageKeys ?? []) slots.push(slotKey(e.address, s));
  return { slots, error: r.error as string | undefined };
}

export interface FootprintOpts {
  sponsor: string;
  calls: Call[];
  gasLimit: bigint;
  maxFeePerGas: bigint;
  block?: string | number;
}

/**
 * Footprint of one sponsored tx, without sending anything.
 * willPay is called directly *as the sender* — the same msg.sender the node uses — so the
 * access list matches the sponsor frame, including for senders the sponsor declines.
 */
export async function footprint(p: JsonRpcProvider, sender: string, o: FootprintOpts): Promise<Footprint> {
  sender = getAddress(sender);
  const nonce = BigInt(await p.getTransactionCount(sender, o.block ?? 'latest'));
  const data = encodeWillPay({ sender, nonce, gasLimit: o.gasLimit, maxFeePerGas: o.maxFeePerGas, calls: o.calls });
  const fp: Footprint = { sender, approved: null, sponsorSlots: [], targetSlots: [] };

  try {
    fp.approved = decodeWillPay(await p.call({ from: sender, to: o.sponsor, data, blockTag: o.block ?? 'latest' }));
  } catch (e: any) {
    fp.approveError = e.shortMessage || e.message;
  }
  const al = await accessList(p, { from: sender, to: o.sponsor, data }, o.block);
  fp.sponsorSlots = al.slots;

  if (o.calls.length) {
    for (const c of o.calls) {
      try {
        const t = await accessList(p, { from: sender, to: c.to, data: c.data }, o.block);
        fp.targetSlots.push(...t.slots);
        if (t.error) fp.targetError = t.error;
      } catch (e: any) {
        fp.targetError = e.shortMessage || e.message;
      }
    }
  }
  return fp;
}

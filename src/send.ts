import { JsonRpcProvider, Wallet, getAddress } from 'ethers';
import { preflight, PreflightInput, PreflightResult } from './preflight.js';
import { signSponsoredTx } from './tx53.js';
import { attribute, Attribution, Outcome } from './attribute.js';
import { CHAIN_ID } from './sponsor.js';

/**
 * Guarded send: preflight → sign the 0x53 tx with exactly the plan preflight checked → broadcast → attribute.
 * Refuses on BLOCK (override with force). Without broadcast it only signs and prints (dry run).
 * After mining, the real outcome is compared with what preflight predicted, so a mismatch is loud.
 */
export interface SendInput extends Omit<PreflightInput, 'sender'> {
  wallet: Wallet;
  broadcast?: boolean;
  /** Send even when preflight says BLOCK (e.g. to reproduce a boundary on purpose). */
  force?: boolean;
  /** Receipt wait timeout (ms). */
  timeoutMs?: number;
  onStatus?: (msg: string) => void;
}

export interface SendResult {
  preflight: PreflightResult;
  status: 'refused' | 'dry-run' | 'mined' | 'timeout' | 'rejected';
  hash?: string;
  raw?: string;
  /** What preflight implies will happen. */
  predicted: Outcome;
  attribution?: Attribution;
  predictionMatched?: boolean;
  error?: string;
}

/** What a preflight verdict implies for the mined outcome. */
export function predictOutcome(r: PreflightResult): Outcome {
  const failed = (id: string) => r.checks.some(c => c.id === id && c.status === 'fail');
  if (failed('sponsor-decision')) return 'declined-sender-paid';
  if (failed('target-sim') || failed('gas-sizing')) return 'sponsored-target-revert';
  return 'sponsored-success';
}

export async function guardedSend(p: JsonRpcProvider, input: SendInput): Promise<SendResult> {
  const say = input.onStatus ?? (() => {});
  const sender = getAddress(input.wallet.address);
  say(`preflight ${sender}…`);
  const pf = await preflight(p, { ...input, sender });
  const predicted = predictOutcome(pf);
  if (pf.verdict === 'BLOCK' && !input.force) return { preflight: pf, status: 'refused', predicted };

  // Sign exactly the plan preflight checked (gasLimit, maxFeePerGas); nonce from the pending pool.
  const nonce = BigInt(await p.getTransactionCount(sender, 'pending'));
  const signed = signSponsoredTx(input.wallet, {
    chainId: CHAIN_ID, nonce,
    maxPriorityFeePerGas: input.priorityFee ?? 0n,
    maxFeePerGas: BigInt(pf.plan.maxFeePerGas),
    gasLimit: BigInt(pf.plan.gasLimit),
    to: input.target, value: input.value ?? 0n, data: input.data,
    payer: input.sponsor, payerData: input.payerData ?? '0x',
  });
  if (!input.broadcast) return { preflight: pf, status: 'dry-run', hash: signed.hash, raw: signed.raw, predicted };

  say(`broadcasting ${signed.hash}…`);
  let hash: string;
  try {
    hash = await p.send('eth_sendRawTransaction', [signed.raw]);
  } catch (e: any) {
    // Pre-inclusion rejections (errcode 164/165, TX_SPONSOR_*) land here: nothing was included, nobody paid.
    return { preflight: pf, status: 'rejected', hash: signed.hash, predicted, error: e?.error?.message || e?.info?.error?.message || e?.shortMessage || e?.message };
  }
  const deadline = Date.now() + (input.timeoutMs ?? 120_000);
  while (Date.now() < deadline) {
    const rc = await p.send('eth_getTransactionReceipt', [hash]);
    if (rc?.blockNumber) {
      // attribute() compares balances at N-1 and N, so wait for N to be readable.
      while ((await p.getBlockNumber()) < Number(rc.blockNumber)) await new Promise(r => setTimeout(r, 500));
      say(`mined in block ${Number(rc.blockNumber)}, attributing…`);
      const a = await attribute(p, hash);
      return { preflight: pf, status: 'mined', hash, predicted, attribution: a, predictionMatched: a.outcome === predicted };
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  return { preflight: pf, status: 'timeout', hash, predicted };
}


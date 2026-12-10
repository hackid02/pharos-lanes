import { JsonRpcProvider, Interface, getAddress, formatEther, formatUnits } from 'ethers';

export type FeeBearer = 'sender' | 'payer' | 'UNRESOLVED';
export type Outcome =
  | 'sponsored-success'        // payer paid, call succeeded
  | 'sponsored-target-revert'  // payer paid, call reverted: quota and payer gas spent for nothing
  | 'declined-sender-paid'     // 0x53 included but the sponsor did not pay: the sender did
  | 'direct'                   // ordinary self-paid tx
  | 'unresolved';

export interface Attribution {
  tx: string;
  block: number;
  type: string;
  status: number;
  sender: string;
  to: string | null;
  /** payer named in the tx / receipt — NOT proof that it paid (declined txs name it too). */
  namedPayer: string | null;
  gasUsed: string;
  effectiveGasPrice: string;
  feeWei: string;
  gasLimit: string;
  maxFeePerGas: string;
  /** Upfront quota reservation: gasLimit × maxFeePerGas. */
  reserveWei: string;
  valueWei: string;
  senderBalance: { prevWei: string; atWei: string; deltaWei: string };
  senderNonceDelta: number;
  /** remainingBudgetWei(sender) on the named payer at N-1 and N, when it exposes one. */
  quota: { prevWei: string; atWei: string; deltaWei: string } | null;
  payerLogs: number;
  feeBearer: FeeBearer;
  outcome: Outcome;
  /** The receipt names a payer, but the sender's balance shows the sender paid. */
  receiptPayerMisleading: boolean;
  explanation: string;
}

const quotaIface = new Interface(['function remainingBudgetWei(address) view returns (uint256)']);
const pros = (w: bigint) => `${formatEther(w)} PROS`;

/**
 * Who actually paid for a mined tx — from state, not from labels. Compares the sender's balance at N-1 vs N
 * with the two possible explanations (sender paid fee + value, or payer paid the fee), checks that the
 * sender sent exactly one tx in that block, and reads the sponsor's quota before/after. When the numbers
 * fit neither explanation (e.g. a transfer to the sender in the same block) the bearer is UNRESOLVED
 * instead of a guess.
 */
export async function attribute(p: JsonRpcProvider, txHash: string): Promise<Attribution> {
  const [tx, rc] = await Promise.all([
    p.send('eth_getTransactionByHash', [txHash]),
    p.send('eth_getTransactionReceipt', [txHash]),
  ]);
  if (!tx || !rc || !rc.blockNumber) throw new Error(`tx ${txHash} not found or not mined`);
  const n = Number(rc.blockNumber);
  const sender = getAddress(tx.from);
  const namedPayer = tx.payer ? getAddress(tx.payer) : rc.payer ? getAddress(rc.payer) : null;
  const status = Number(rc.status);
  const gasUsed = BigInt(rc.gasUsed);
  const egp = BigInt(rc.effectiveGasPrice ?? tx.gasPrice);
  const fee = gasUsed * egp;
  const value = BigInt(tx.value ?? 0);
  const gasLimit = BigInt(tx.gas);
  const maxFee = BigInt(tx.maxFeePerGas ?? tx.gasPrice);

  const [b0, b1, n0, n1] = await Promise.all([
    p.getBalance(sender, n - 1), p.getBalance(sender, n),
    p.getTransactionCount(sender, n - 1), p.getTransactionCount(sender, n),
  ]);
  const delta = b1 - b0;
  const nonceDelta = n1 - n0;

  let quota: Attribution['quota'] = null;
  if (namedPayer) {
    try {
      const data = quotaIface.encodeFunctionData('remainingBudgetWei', [sender]);
      const [q0, q1] = await Promise.all([
        p.call({ to: namedPayer, data, blockTag: n - 1 }), p.call({ to: namedPayer, data, blockTag: n }),
      ]);
      if (q0.length >= 66 && q1.length >= 66)
        quota = { prevWei: BigInt(q0).toString(), atWei: BigInt(q1).toString(), deltaWei: (BigInt(q1) - BigInt(q0)).toString() };
    } catch { /* sponsor exposes no per-sender quota */ }
  }
  const payerLogs = namedPayer ? (rc.logs ?? []).filter((l: any) => l.address?.toLowerCase() === namedPayer.toLowerCase()).length : 0;

  // Value moves only on success.
  const moved = status === 1 ? value : 0n;
  let feeBearer: FeeBearer = 'UNRESOLVED';
  if (nonceDelta === 1) {
    if (delta === -(fee + moved)) feeBearer = 'sender';
    else if (namedPayer && delta === -moved) feeBearer = 'payer';
  }

  const is53 = Number(tx.type) === 0x53;
  let outcome: Outcome = 'unresolved';
  let explanation: string;
  if (feeBearer === 'UNRESOLVED') {
    explanation = nonceDelta !== 1
      ? `sender sent ${nonceDelta} txs in block ${n}; balance delta ${pros(delta)} cannot be split per tx`
      : `sender balance moved ${pros(delta)}, which fits neither "sender paid ${pros(fee + moved)}" nor "payer paid" (likely another transfer in the same block)`;
  } else if (!is53 || !namedPayer) {
    outcome = feeBearer === 'sender' ? 'direct' : 'unresolved';
    explanation = `ordinary tx: the sender paid ${pros(fee)} (${gasUsed} gas × ${formatUnits(egp, 'gwei')} gwei)`;
  } else if (feeBearer === 'payer') {
    outcome = status === 1 ? 'sponsored-success' : 'sponsored-target-revert';
    const q = quota ? `; sender quota ${pros(BigInt(quota.deltaWei))} (reserve ${pros(gasLimit * maxFee)}, actual fee ${pros(fee)})` : '';
    explanation = status === 1
      ? `sponsored: the payer paid ${pros(fee)}, sender balance unchanged${q}`
      : `sponsored but the call reverted: the payer still paid ${pros(fee)} and quota was spent for nothing${q}`;
  } else {
    outcome = 'declined-sender-paid';
    explanation = `0x53 tx included but NOT sponsored: the sender paid ${pros(fee)}` +
      `${quota ? (quota.deltaWei === '0' ? ', quota untouched' : `, quota moved ${pros(BigInt(quota.deltaWei))}`) : ''} — the receipt still names ${namedPayer} as payer`;
  }

  return {
    tx: txHash, block: n, type: `0x${Number(tx.type).toString(16)}`, status, sender, to: tx.to ? getAddress(tx.to) : null, namedPayer,
    gasUsed: gasUsed.toString(), effectiveGasPrice: egp.toString(), feeWei: fee.toString(),
    gasLimit: gasLimit.toString(), maxFeePerGas: maxFee.toString(), reserveWei: (gasLimit * maxFee).toString(), valueWei: value.toString(),
    senderBalance: { prevWei: b0.toString(), atWei: b1.toString(), deltaWei: delta.toString() },
    senderNonceDelta: nonceDelta, quota, payerLogs, feeBearer, outcome,
    receiptPayerMisleading: Boolean(namedPayer) && feeBearer === 'sender',
    explanation,
  };
}

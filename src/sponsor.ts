import { Interface } from 'ethers';

export const CHAIN_ID = 688689n;

export const CTX_TUPLE =
  '(uint256 chainId, address sender, uint64 nonce, uint64 gasLimit, uint256 maxFeePerGas, uint256 effectivePriorityFeePerGas, (address to, uint256 value, bytes data)[] calls, bytes payerData)';

export const sponsorIface = new Interface([
  `function willPay(${CTX_TUPLE} ctx) returns (bool)`,
]);

export interface Call {
  to: string;
  value: bigint;
  data: string;
}

export interface PaymentContextInput {
  sender: string;
  nonce: bigint;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  priorityFee?: bigint;
  calls: Call[];
  payerData?: string;
}

/** Encode the calldata the node uses when it asks a sponsor `willPay(ctx)` (selector 0x1e0cf379). */
export function encodeWillPay(c: PaymentContextInput): string {
  return sponsorIface.encodeFunctionData('willPay', [[
    CHAIN_ID,
    c.sender,
    c.nonce,
    c.gasLimit,
    c.maxFeePerGas,
    c.priorityFee ?? 0n,
    c.calls.map(x => [x.to, x.value, x.data]),
    c.payerData ?? '0x',
  ]]);
}

export function decodeWillPay(ret: string): boolean {
  return Boolean(sponsorIface.decodeFunctionResult('willPay', ret)[0]);
}

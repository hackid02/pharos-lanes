// Pharos type 0x53 sponsored-transaction encoder.
// Ported from the Pharos starter kit (lib/sponsored_tx.js, Apache-2.0, © Pharos Network) to TypeScript.
// Canonical minimal RLP integers (0 → '0x'); r/s are RLP integers, so leading zero bytes are stripped
// (otherwise ~1 in 128 signatures is rejected with TX_DECODE_FAILED).
import { Wallet, encodeRlp, keccak256, concat, getAddress, hexlify, getBytes, zeroPadValue, ZeroAddress, Signature } from 'ethers';

export const TX_TYPE = 0x53;

export interface SponsoredTxFields {
  chainId: bigint;
  nonce: bigint;
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  gasLimit: bigint;
  to: string;
  value?: bigint;
  data?: string;
  accessList?: { address: string; storageKeys: string[] }[];
  payer: string;
  payerData?: string;
}

export function rlpUint(v: bigint | number): string {
  const n = BigInt(v);
  if (n < 0n) throw new Error(`negative value cannot be RLP-encoded: ${v}`);
  if (n === 0n) return '0x';
  const h = n.toString(16);
  return '0x' + (h.length % 2 ? '0' + h : h);
}

const rlpAddress = (a?: string | null) => (a ? getAddress(a).toLowerCase() : '0x');
const rlpAccessList = (l: SponsoredTxFields['accessList'] = []) =>
  l.map(({ address, storageKeys }) => [rlpAddress(address), (storageKeys ?? []).map(k => hexlify(zeroPadValue(k, 32)))]);

function body(tx: SponsoredTxFields) {
  return [
    rlpUint(tx.chainId), rlpUint(tx.nonce), rlpUint(tx.maxPriorityFeePerGas), rlpUint(tx.maxFeePerGas), rlpUint(tx.gasLimit),
    rlpAddress(tx.to), rlpUint(tx.value ?? 0n), hexlify(tx.data ?? '0x'), rlpAccessList(tx.accessList),
    rlpAddress(tx.payer), hexlify(getBytes(tx.payerData ?? '0x')),
  ];
}

/** The digest the SENDER signs. Only the sender signs: a contract payer authorizes on-chain via willPay. */
export const senderDigest = (tx: SponsoredTxFields) => keccak256(concat([new Uint8Array([TX_TYPE]), encodeRlp(body(tx))]));

export function signSponsoredTx(wallet: Wallet, tx: SponsoredTxFields): { raw: string; hash: string; sender: string; payer: string } {
  const payer = getAddress(tx.payer);
  if (payer === ZeroAddress) throw new Error('payer must not be the zero address');
  const sig = Signature.from(wallet.signingKey.sign(senderDigest(tx)));
  const raw = concat([new Uint8Array([TX_TYPE]), encodeRlp([...body(tx), rlpUint(sig.yParity), rlpUint(BigInt(sig.r)), rlpUint(BigInt(sig.s))])]);
  return { raw: hexlify(raw), hash: keccak256(raw), sender: wallet.address, payer };
}

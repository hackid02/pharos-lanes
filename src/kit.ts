import { JsonRpcProvider, Wallet, Interface, formatEther, getAddress } from 'ethers';
import { preflight, PreflightResult, SPONSOR_REGISTRY } from './preflight.js';
import { signSponsoredTx } from './tx53.js';
import { LanesProvider } from './provider.js';
import { CHAIN_ID } from './sponsor.js';

/**
 * Drop-in replacement for the starter kit's Track 2 `SponsoredPreflightGuard`
 * (tracks/02-preflight-guard/preflight_guard.mjs). Same constructor, same `validateAndSign()` call, same
 * result shape ({ approved, reason, ... } / { approved: true, gasPlan, signed }), so kit code such as
 * tracks/03-gasless-agent keeps working after changing one import:
 *
 *   - import { SponsoredPreflightGuard } from '../02-preflight-guard/preflight_guard.mjs';
 *   + import { SponsoredPreflightGuard } from 'pharos-lanes/kit';
 *
 * Behind it runs the full Lanes preflight instead of the kit's 3 checks. Differences, measured live
 * (evidence/kit-guard-compare.md):
 *   - the kit guard estimates gas without the sponsor's gas ceiling, so against ChallengeSponsor the estimate
 *     reverts and it refuses EVERY call (SPONSORED_ESTIMATE_FAILED), good or bad. Lanes caps the estimate.
 *   - refusals name the cause: SPONSOR_DECLINED (with checkPayment's reason), QUOTA_INSUFFICIENT, target revert
 *     with the decoded error, gas-price cap (errcode 165), water level, pending payer exit.
 *   - signs at 2 × baseFee instead of eth_gasPrice: same fee on Atlantic, ~5× less quota reserved per call.
 *   - optional strict mode refuses a SERIALIZED or nondeterministic sponsor policy.
 * `result.lanes` holds the full preflight report.
 */

export interface KitRpc {
  call?: (method: string, params?: unknown[]) => Promise<any>;
  provider?: JsonRpcProvider;
}

export interface KitConfig {
  rpcUrl?: string;
  network?: { chainId?: number | string; defaultRpcUrl?: string };
  contracts?: { sponsorRegistry?: string };
}

export interface GuardOptions {
  /** Extra floor on the payer's locked registry balance (kit option). Lanes also checks the real water level. */
  minPoolWatermarkWei?: bigint;
  /** Refuse gasLimits above this (kit option, default 500,000). */
  maxAllowedGasLimit?: bigint | number;
  /** Override the fee: default 2 × baseFee. Pass the kit's eth_gasPrice to reproduce the kit, at ~5× the quota. */
  maxFeePerGas?: bigint;
  priorityFee?: bigint;
  /** Other senders to test parallel safety against. */
  peers?: string[];
  /** Real sponsored txs to fetch as write evidence (default 0: keeps the public RPC budget for your app). */
  history?: number;
  /** Local willPay opcode trace (policy rules + exact write set). Default true. */
  trace?: boolean;
  /** Also refuse on WARN (SERIALIZED sponsor, nondeterministic policy, bloated gas, < 3 calls of quota). Default false. */
  strict?: boolean;
  /** Use this provider instead of the kit rpc's. */
  provider?: JsonRpcProvider;
}

export interface TxRequest {
  payer: string;
  to: string;
  data?: string;
  value?: bigint;
  payerData?: string;
  /** Explicit gasLimit; default estimate × 1.2 like the kit. */
  gasLimit?: bigint;
}

export interface GasPlan {
  estimatedGas: bigint | null;
  gasLimit: bigint;
  bufferPercent: number;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  upfrontReserveWei: bigint;
  upfrontReservePros: string;
}

export type GuardResult =
  | { approved: true; gasPlan: GasPlan; signed: { raw: string; hash: string; sender: string; payer: string }; lanes: PreflightResult; warnings: string[] }
  | { approved: false; reason: string; detail?: string; remediation?: string; savedQuotaBurn?: boolean; lanes?: PreflightResult; [k: string]: unknown };

/** Lanes check id → the kit guard's reason codes (kit names kept where the kit has one). */
const REASONS: Record<string, string> = {
  chain: 'WRONG_CHAIN',
  'sender-activated': 'SENDER_NOT_ACTIVATED',
  'registry-paused': 'REGISTRY_PAUSED',
  'payer-exit': 'SPONSOR_WITHDRAW_PENDING',
  'gas-price-cap': 'SPONSOR_GAS_PRICE_CAP_EXCEEDED',
  'water-level': 'SPONSOR_POOL_BELOW_WATERMARK',
  'fee-floor': 'FEE_BELOW_BASE_FEE',
  'gas-sizing': 'GAS_LIMIT_BELOW_ESTIMATE',
  'sponsor-decision': 'SPONSOR_DECLINED',
  quota: 'QUOTA_INSUFFICIENT',
  'target-sim': 'SPONSORED_SIMULATION_FAILED',
  'node-sim': 'SPONSORED_SIMULATION_FAILED',
  parallel: 'SPONSOR_NOT_PARALLEL_SAFE',
  policy: 'SPONSOR_POLICY_NONDETERMINISTIC',
  'fee-reserve': 'FEE_OVER_RESERVES_QUOTA',
};
/** Failures that happen before any quota or gas is spent, i.e. the guard saved a burn. */
const SAVES_BURN = new Set(['target-sim', 'node-sim', 'gas-sizing', 'quota']);

const registryIface = new Interface(['function lockedBalanceOf(address) view returns (uint256)']);

export class SponsoredPreflightGuard {
  readonly provider: JsonRpcProvider;
  readonly minPoolWatermarkWei: bigint;
  readonly maxAllowedGasLimit: bigint;
  private readonly registry: string;

  constructor(rpc: KitRpc | JsonRpcProvider | string | null, config: KitConfig = {}, readonly options: GuardOptions = {}) {
    const url = typeof rpc === 'string' ? rpc : config.rpcUrl ?? config.network?.defaultRpcUrl ?? 'https://atlantic.dplabs-internal.com';
    this.provider = options.provider
      ?? (rpc && typeof rpc === 'object' && 'provider' in rpc && rpc.provider ? rpc.provider
        : rpc && typeof rpc === 'object' && typeof (rpc as JsonRpcProvider).getBlock === 'function' ? (rpc as JsonRpcProvider)
          : new LanesProvider(url));
    if (config.network?.chainId !== undefined && BigInt(config.network.chainId) !== CHAIN_ID)
      throw new Error(`pharos-lanes/kit: config chainId ${config.network.chainId} is not Atlantic (${CHAIN_ID})`);
    this.minPoolWatermarkWei = options.minPoolWatermarkWei ?? 0n;
    this.maxAllowedGasLimit = BigInt(options.maxAllowedGasLimit ?? 500_000n);
    this.registry = config.contracts?.sponsorRegistry ?? SPONSOR_REGISTRY;
  }

  /** Preflight only: the full Lanes report, nothing signed. */
  async check(sender: string, tx: TxRequest): Promise<PreflightResult> {
    const o = this.options;
    return preflight(this.provider, {
      sender: getAddress(sender), sponsor: tx.payer, target: tx.to, data: tx.data ?? '0x', value: tx.value ?? 0n,
      payerData: tx.payerData, gasLimit: tx.gasLimit, maxFeePerGas: o.maxFeePerGas, priorityFee: o.priorityFee,
      peers: o.peers, history: o.history ?? 0, trace: o.trace,
    });
  }

  async validateAndSign(senderWallet: Wallet, txRequest: TxRequest): Promise<GuardResult> {
    const pf = await this.check(senderWallet.address, txRequest);
    const plan = { gasLimit: BigInt(pf.plan.gasLimit), maxFeePerGas: BigInt(pf.plan.maxFeePerGas) };
    const blocking = pf.checks.filter(c => c.status === 'fail' || (this.options.strict && c.status === 'warn'));
    const warnings = pf.checks.filter(c => c.status === 'warn').map(c => `${c.id}: ${c.detail}`);

    if (blocking.length) {
      const c = blocking[0];
      const reason = c.id === 'gas-sizing' && pf.plan.estimatedGas === null ? 'SPONSORED_ESTIMATE_FAILED' : REASONS[c.id] ?? c.id.toUpperCase().replace(/-/g, '_');
      return {
        approved: false, reason, detail: c.detail, remediation: c.fix,
        ...(SAVES_BURN.has(c.id) || c.id === 'sponsor-decision' ? { savedQuotaBurn: true } : {}),
        ...(c.id === 'sponsor-decision' ? { savedSenderGas: true } : {}),
        ...(c.id === 'gas-sizing' ? { computedGasLimit: pf.plan.gasLimit } : {}),
        lanes: pf,
      };
    }

    // Kit options on top of Lanes' own checks.
    if (plan.gasLimit > this.maxAllowedGasLimit)
      return { approved: false, reason: 'GAS_LIMIT_EXCEEDS_POLICY_CAP', computedGasLimit: plan.gasLimit.toString(), lanes: pf };
    if (this.minPoolWatermarkWei > 0n) {
      const locked = BigInt(await this.provider.call({ to: this.registry, data: registryIface.encodeFunctionData('lockedBalanceOf', [txRequest.payer]) }));
      if (locked < this.minPoolWatermarkWei)
        return { approved: false, reason: 'SPONSOR_POOL_BELOW_WATERMARK', poolBalancePros: formatEther(locked), lanes: pf };
    }

    const nonce = BigInt(await this.provider.getTransactionCount(senderWallet.address, 'pending'));
    const tip = this.options.priorityFee ?? 0n;
    const signed = signSponsoredTx(senderWallet, {
      chainId: CHAIN_ID, nonce, maxPriorityFeePerGas: tip, maxFeePerGas: plan.maxFeePerGas, gasLimit: plan.gasLimit,
      to: txRequest.to, value: txRequest.value ?? 0n, data: txRequest.data ?? '0x', payer: txRequest.payer, payerData: txRequest.payerData ?? '0x',
    });
    const reserve = plan.gasLimit * plan.maxFeePerGas;
    return {
      approved: true,
      gasPlan: {
        estimatedGas: pf.plan.estimatedGas === null ? null : BigInt(pf.plan.estimatedGas), gasLimit: plan.gasLimit, bufferPercent: 20,
        maxFeePerGas: plan.maxFeePerGas, maxPriorityFeePerGas: tip, upfrontReserveWei: reserve, upfrontReservePros: formatEther(reserve),
      },
      signed, lanes: pf, warnings,
    };
  }
}

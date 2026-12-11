### Kit guard vs `pharos-lanes/kit`: same call, same chain

Block ≈ 34429021 · Pharos Atlantic. Each row runs the starter kit's `tracks/02-preflight-guard` `SponsoredPreflightGuard` and the Lanes drop-in on identical inputs (`new Guard(rpc, config)`, `validateAndSign(wallet, tx)`). Both are dry runs: they sign, **nothing is broadcast**. Reproduce: `node scripts/kit-compare.mjs --kit <starter-kit>`.

| Scenario | Kit guard | Lanes drop-in | Quota reserved (kit) | Quota reserved (Lanes) |
|---|---|---|---|---|
| A run(1) via ChallengeSponsor (happy path) | refused: SPONSORED_ESTIMATE_FAILED | approved, signed | — | 0.000106954 PROS (53477 gas × 2 gwei) |
| A run(0): target reverts (ZeroInput) | refused: SPONSORED_ESTIMATE_FAILED | refused: SPONSORED_SIMULATION_FAILED | — | — |
| C run(1): zero budget, sponsor declines | refused: SPONSORED_ESTIMATE_FAILED | refused: SPONSOR_DECLINED | — | — |
| B run(1): control sender | refused: SPONSORED_ESTIMATE_FAILED | approved, signed | — | 0.000106954 PROS (53477 gas × 2 gwei) |
| A via HotSlotSponsor (not a funded payer) | refused: SPONSOR_POOL_BELOW_WATERMARK | refused: SPONSOR_GAS_PRICE_CAP_EXCEEDED | — | — |

**Lanes reasons, in detail**

- *A run(0): target reverts (ZeroInput)*: `SPONSORED_SIMULATION_FAILED`: reverts: ZeroInput() 0xaf458c07 — the sponsor WOULD approve, so this burns 0.0003 PROS of quota and the payer pays gasUsed for nothing
- *C run(1): zero budget, sponsor declines*: `SPONSOR_DECLINED`: willPay → false — checkPayment: InsufficientBudget, remaining 0.0 PROS. A declined 0x53 tx is still included and the SENDER pays its gas.
- *A via HotSlotSponsor (not a funded payer)*: `SPONSOR_GAS_PRICE_CAP_EXCEEDED`: payer has no cap set in SponsorRegistry — not a funded sponsor; the RPC refuses every tx (TX_SPONSOR_GASPRICE_TOO_HIGH (errcode 165, verified on Atlantic))

**Drop-in check: the kit's Track 3 agent loop with one import changed**

`tracks/03-gasless-agent/gasless_agent_loop.mjs` run unmodified except `import { SponsoredPreflightGuard } from 'pharos-lanes/kit'` (dry run, `broadcast: false`):

- A run(1): `READY_FOR_GASLESS_EXECUTION`
- A run(0): `PREFLIGHT_ABORTED_NO_QUOTA_BURNED (SPONSORED_SIMULATION_FAILED)`
- C run(1): `PREFLIGHT_ABORTED_NO_QUOTA_BURNED (SPONSOR_DECLINED)`

**Why the kit guard refuses the happy path**

The guard calls `sizeSponsoredGas()` without `estimateGasCeiling`, so `eth_estimateGas` runs at the node's default gas ceiling; ChallengeSponsor declines any gasLimit above 300000 (GasLimitTooHigh), the sponsored estimate reverts, and the guard returns `SPONSORED_ESTIMATE_FAILED` for every call. The kit's own `lib/sponsored_step.mjs` passes the ceiling; the Track 2 guard does not. Measured just now on the same RPC:

- without ceiling: estimate **fails (execution reverted (no data present; likely require(false) o)**
- with `estimateGasCeiling: 300000`: estimate 44564 → gasLimit 53477 at 10 gwei = **0.00053477 PROS** reserved per call (the kit signs at eth_gasPrice). Lanes reserves 0.000106954 PROS for the same call (2 × baseFee): same fee charged, 5.0× more calls per budget.

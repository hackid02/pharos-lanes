# Submission Proof — pharos-lanes (Track 2: preflight tool)

> **Status: FINAL.** cohort_111 budgets granted (A 0.02 / B 0.01 / C 0 PROS); all boundary txs
> confirmed on-chain 2026-12-10 17:33–17:35 UTC. Every Lanes prediction was generated **before** any
> tx was sent and matched the receipt ([evidence/boundary-verification.md](evidence/boundary-verification.md)).

- **Team**: hackid (cohort_111) · GitHub [hackid02](https://github.com/hackid02)
- **Track**: 2 — Preflight tool / SDK
- **Repo**: https://github.com/hackid02/pharos-lanes · commit: *(final hash recorded at submission)*
- **Package**: [`pharos-lanes` on npm](https://www.npmjs.com/package/pharos-lanes): `npx pharos-lanes audit | preflight | send | check | watch | attribute | verify`
- **Live inspector**: https://hackid02.github.io/pharos-lanes/ (the same library in the browser, read-only)
- **One-command proof check**: `npx pharos-lanes verify evidence/claims.json` re-derives every on-chain claim below from chain state (13/13 hold; CI runs it on every push). `npm run reproduce` re-derives **everything** (tests, claims, checks, audits, preflights, edges): 16/16, [evidence/reproduce.md](evidence/reproduce.md)
- **Environment**: Pharos Atlantic testnet, chain ID `688689`, public RPC `https://atlantic.dplabs-internal.com`

## Summary

Lanes is a read-only preflight tool and SDK for Pharos sponsored transactions: before signing, it
checks every way a `0x53` tx can be rejected, declined (sender pays), burn quota on a target revert, or
over-reserve quota through gas bloat — and, uniquely, whether the sponsor's `willPay` footprint forces
senders to serialize. It proves which slots are actually written by diffing storage at block N-1 → N,
and caught a deliberately "hot-slot" sponsor on-chain. After mining, `attribute` says who really paid from
balance and nonce deltas (declined receipts still name the sponsor as `payer`), and `verify` lets a reviewer re-derive
every claim in this file with one command. Along the way we found that Atlantic returns **errcode 165** for the
gas-price refusal, where the kit's table says 160 ([evidence/errcode-probe-gasprice.json](evidence/errcode-probe-gasprice.json)).

**v0.4.0 additions** (evidence in [the section below](#additional-on-chain-evidence--v040-policy-audit-beforeafter-fix-guarded-send)):
`audit` checks every rule of the kit's `SPONSOR_POLICY_NOTES` against an **opcode trace** of the deployed `willPay`
(replayed in a local EVM, result cross-checked with the node's own `eth_call`). It found that the public
**FaucetSponsor reads `block.timestamp`** (its daily allowance), which the notes advise against. A before/after pair
(HotSlotSponsor → ShardedSponsor) shows **SERIALIZED → PARALLEL-SAFE** on-chain. `send` puts the preflight in the
signing path, and two guarded sends from A proved that signing at `eth_gasPrice` (the kit's default) burns **5× the
quota** of signing at 2 × baseFee for the identical fee.

## Accounts

| Role | Address |
|---|---|
| A — experiments | `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` |
| B — clean control | `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` |
| C — zero quota | `0x03582AC4EFc6603D419700d297664E9a7B440d13` |

## Initial account & quota snapshots

| Snapshot | Block | A budget | B budget | C budget | File |
|---|---|---|---|---|---|
| Pre-grant | 34329424 | 0 | 0 | 0 | [evidence/snapshot-pre-grant.json](evidence/snapshot-pre-grant.json) |
| Initial (before boundary txs) | 34338382 | 0.02 | 0.01 | 0 | [evidence/snapshot-initial.json](evidence/snapshot-initial.json) |
| After boundary txs | 34338666 | 0.0185 | 0.00946523 | 0 | [evidence/snapshot-final.json](evidence/snapshot-final.json) |

Initial balances / nonces: A 0.01991126 PROS / 2 · B 0.019979 / 1 · C 0.019787973 / 3.
Final: A 0.019852992 / 5 · B 0.019979 / 2 · C 0.019758853 / 4. B's balance never moved.

## Confirmed boundary transactions

All on ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`, effective gas price 1 gwei,
maxFeePerGas 10 gwei. Per-tx N-1 → N readings: [evidence/tx-deltas.json](evidence/tx-deltas.json)
(`node scripts/tx-deltas.cjs <hash…>`, read-only).

| # | Step | Tx | Block | Type | Status | gasLimit | gasUsed | Fee (PROS) | Fee bearer | Sender budget Δ |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | C spoof (C has 0 quota) | [`0xb82510ae…`](https://atlantic.pharosscan.xyz/tx/0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c) | 34338531 | 0x53 | 0 (declined) | 150000 | 29120 | 0.00002912 | **C** (Δbal −0.00002912) | 0 |
| 2 | A tamper (gasLimit 300001 > cap) | [`0x72858538…`](https://atlantic.pharosscan.xyz/tx/0x7285853890d6a5fe00f6686747d679bfe61a8527c98238459cf4ea5ef3957891) | 34338546 | 0x53 | 0 (declined) | 300001 | 28318 | 0.000028318 | **A** (Δbal −0.000028318) | 0 |
| 3 | B clean control `run(1)` | [`0x6ddfe86f…`](https://atlantic.pharosscan.xyz/tx/0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8) | 34338563 | 0x53 | 1 | 53477 | 34266 | 0.000034266 | **Payer** (B Δbal 0) | −0.00053477 |
| 4 | A approved `run(0)`, target reverts | [`0x83685dae…`](https://atlantic.pharosscan.xyz/tx/0x83685dae613c58f0046c4ff926331729b37f764c7ab2f55d25e6a98a4ace808d) | 34338605 | 0x53 | 0 (target revert) | 150000 | 34233 | 0.000034233 | **Payer** (A Δbal 0) | −0.0015 |
| 5 | A direct self-paid `willPay` (control) | [`0x08ef0c00…`](https://atlantic.pharosscan.xyz/tx/0x08ef0c0025abd1c3b49e422c37407298ae0d2507b0fe75cee2bb343a31cb9d31) | 34338621 | 0x2 | 1 | 120000 | 29950 | 0.00002995 | **A** (Δbal −0.00002995) | 0 |

Each snapshot records balance, nonce, and `ChallengeSponsor.remainingBudgetWei` for A/B/C at one
stated block height (`node scripts/snapshot.cjs <label>`).

## Boundary 1 — Per-sender quota isolation & fee attribution (Category B, on-chain) ✅

**Claim.** ChallengeSponsor's `willPay` writes only the sender's own `remainingBudgetWei` slot. A
sponsored `run(1)` from A reduces A's budget by exactly the reservation, leaves B's budget unchanged,
and the fee is borne by the payer, not A.

**Lanes prediction (before sending)** — `pharos-lanes check --senders A,B --env .env`:
A and B share only slot `0x…01` of ChallengeSponsor (read-only); A's budget slot
`0x9bb928ce…67b0` and B's budget slot `0x7149272b…b2f0` are per-sender → parallel-safe.
See [evidence/lanes-challenge-sponsor.md](evidence/lanes-challenge-sponsor.md).

**On-chain verification.** Two independent sponsored txs, each from a different sender. In each, only the
sender's own budget and slot moved, and the payer covered the fee.

*A, tx 4 [`0x83685dae…`](https://atlantic.pharosscan.xyz/tx/0x83685dae613c58f0046c4ff926331729b37f764c7ab2f55d25e6a98a4ace808d), block N = 34338605:*

| Reading | Block N-1 | Block N | Δ |
|---|---|---|---|
| `remainingBudgetWei(A)` | 20000000000000000 | 18500000000000000 | −1500000000000000 = 150000 × 10 gwei (reservation) |
| `remainingBudgetWei(B)` | 9465230000000000 | 9465230000000000 | 0 |
| `remainingBudgetWei(C)` | 0 | 0 | 0 |
| A balance | 19882942000000000 | 19882942000000000 | 0 (payer paid 34233 × 1 gwei) |
| Storage slot A `0x9bb928ce…67b0` | | | written |
| Storage slot B `0x7149272b…b2f0` | | | unchanged |

*B, tx 3 [`0x6ddfe86f…`](https://atlantic.pharosscan.xyz/tx/0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8), block N = 34338563:*

| Reading | Block N-1 | Block N | Δ |
|---|---|---|---|
| `remainingBudgetWei(B)` | 10000000000000000 | 9465230000000000 | −534770000000000 = 53477 × 10 gwei |
| `remainingBudgetWei(A)` | 20000000000000000 | 20000000000000000 | 0 |
| B balance | 19979000000000000 | 19979000000000000 | 0 (payer paid 34266 × 1 gwei) |
| Storage slot B `0x7149272b…b2f0` | | | written |
| Storage slot A `0x9bb928ce…67b0` | | | unchanged |

Both txs emitted `QuotaReserved` for their own sender only. Lanes predicted the footprint (only the
per-sender slot written), and the N-1 → N storage diff confirmed it.

## Boundary 2 — Approved call whose target reverts still burns quota (Category B) — preflight ✅, on-chain ✅

**Claim.** `willPay` runs before the target. If it approves and `run(0)` then reverts, the quota
reservation and the payer's `gasUsed` are still spent. Lanes predicts this and blocks it before signing.

**Reproducible preflight decision** ([evidence/preflight-revert-trap.md](evidence/preflight-revert-trap.md)):

| Input | Value |
|---|---|
| Sender | A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` |
| Payer | FaucetSponsor `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356` (block 34331011) |
| Call | ReferenceApp `run(0)`, value 0, gasLimit 150000, maxFeePerGas 10 gwei |
| Sponsor decision | `willPay` → `true` |
| Target | reverts `ZeroInput()` (`0xaf458c07`) |
| Decision | **BLOCK** (exit 4): "the sponsor WOULD approve, so this burns 0.0015 PROS of quota" |

Reproduce: `npx pharos-lanes preflight --sender A --env .env --sponsor 0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356 --data 0xa444f5e9` + 32 zero bytes.

**On-chain** (kit kata 02 against ChallengeSponsor). Lanes preflight ran on the exact tx inputs at
17:32:13 UTC, before broadcast, and predicted **BLOCK: approved-then-reverts**
([evidence/boundary-predictions.json](evidence/boundary-predictions.json)). Tx 4 [`0x83685dae…`](https://atlantic.pharosscan.xyz/tx/0x83685dae613c58f0046c4ff926331729b37f764c7ab2f55d25e6a98a4ace808d), block 34338605:
status 0, `QuotaReserved` present, `remainingBudgetWei(A)` 0.02 → 0.0185 (−0.0015 reserved, not
refunded although only 0.000034233 of gas was used), A's balance Δ 0, payer charged 0.000034233.
Control: tx 5 (a direct, self-paid type-2 `willPay` from A) was charged to A and left A's budget
untouched. Kit verdict: `revertChargedToPayer`, `quotaSpentOnRevert`, `directChargedToSender`,
`directBudgetUntouched`, `bBudgetIndependentOfA` all true.

## Boundary 3 — Unauthorized sender is declined (Category A) — preflight ✅, on-chain ✅

**Claim.** Zero-quota C cannot obtain sponsorship, including by naming A in `payerData`; the
decline writes nothing and does not touch A's or B's counters.

**Reproducible preflight decision** (no tx sent):

| Input | Value |
|---|---|
| Sender | C `0x03582AC4EFc6603D419700d297664E9a7B440d13` |
| Payer | ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B` |
| Call | ReferenceApp `run(1)`, value 0, gasLimit 150000, maxFeePerGas 1 gwei |
| `willPay` as C | `false` |
| `checkPayment` reason | `InsufficientBudget` (budget 0) |
| Access list | slot `0x…01` (shared, read-only) + C's own budget slot `0x40ae79e8…71f7` |

Reproduce: `npx pharos-lanes preflight --sender C --env .env` → **BLOCK**: "willPay → false —
checkPayment: InsufficientBudget … A declined 0x53 tx is still included and the SENDER pays its gas"
([evidence/preflight-c-declined.md](evidence/preflight-c-declined.md)).

**On-chain** (kit kata 01). Lanes predicted **BLOCK: declined (InsufficientBudget)** before broadcast.
Tx 1 [`0xb82510ae…`](https://atlantic.pharosscan.xyz/tx/0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c), block 34338531: included with status 0 and no `QuotaReserved` log. Budgets A/B/C
unchanged (0.02 / 0.01 / 0). C's balance went 0.019787973 → 0.019758853 (−0.00002912 = 29120 × 1 gwei),
so **the sender paid**, and no sponsor slots were written.
Same category: tx 2 (A sends a tampered gasLimit of 300001) was declined with `GasLimitTooHigh`. A paid
0.000028318 and A's budget stayed at 0.02, so even a quota holder cannot bypass the gas cap. Lanes
predicted BLOCK for this too.

## Account B clean control ✅

B sent exactly one tx: tx 3 [`0x6ddfe86f…`](https://atlantic.pharosscan.xyz/tx/0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8), a sponsored `run(1)` with status 1. B's balance delta was 0,
`QuotaReserved(B, nonce 1, 534770000000000, remaining 9465230000000000)` was emitted, and the payer
bore 0.000034266. Lanes preflight said **GO** beforehand. Kata 02 reused this receipt rather than
sending a second B tx.

## Additional on-chain evidence — serialization caught (done)

[`contracts/HotSlotSponsor.sol`](contracts/HotSlotSponsor.sol) follows the identity rule but bumps a
global counter in slot 0 on every approval. Deployed at `0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA`
(deploy tx [`0xbf5e493e…d056`](https://atlantic.pharosscan.xyz/tx/0xbf5e493e5ea63188111d514cd35777cc46a7e4bdc7d572b5d1f416dbe07bd056)).
Two direct self-paid `willPay` calls:

| From | Tx | Block | Slots written (N-1 → N) |
|---|---|---|---|
| A | [`0x7aef4f20…a26d`](https://atlantic.pharosscan.xyz/tx/0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d) | 34323116 | slot 0 (shared) + A's slot |
| C | [`0xecce05b6…7e92`](https://atlantic.pharosscan.xyz/tx/0xecce05b664ae6c5430b16546cc6b9eab1d59ff05c949cdea77f5ded9ba5f7e92) | 34323120 | slot 0 (shared) + C's slot |

Lanes verdict: **SERIALIZED** (exit code 2) — [evidence/lanes-hotslot-sponsor.md](evidence/lanes-hotslot-sponsor.md).
Same tool on ChallengeSponsor and FaucetSponsor: **PARALLEL-SAFE**.

## Additional on-chain evidence — v0.4.0: policy audit, before/after fix, guarded send

All txs below are from our own wallets A and C (B was not used again). Every one is a claim in
[evidence/claims.json](evidence/claims.json), re-checked by `verify` (13/13).

**1. Before → after fix (Category B: shared state / quota accounting).** [ShardedSponsor](contracts/ShardedSponsor.sol) is
[HotSlotSponsor](contracts/HotSlotSponsor.sol) with the global counter replaced by a per-sender mapping and an event.
Both are verified on pharosscan and unfunded (called directly, self-paid).

| Contract | Tx | From | Storage N-1 → N | Claim |
|---|---|---|---|---|
| HotSlotSponsor [`0x0d53…90fA`](https://atlantic.pharosscan.xyz/address/0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA) | [`0x7aef4f20…`](https://atlantic.pharosscan.xyz/tx/0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d) | A | **slot 0 changed** (global) | `hotslot-A` |
| | [`0xecce05b6…`](https://atlantic.pharosscan.xyz/tx/0xecce05b664ae6c5430b16546cc6b9eab1d59ff05c949cdea77f5ded9ba5f7e92) | C | **slot 0 changed** again → every sender conflicts | `hotslot-C` |
| ShardedSponsor [`0x7776…92a3`](https://atlantic.pharosscan.xyz/address/0x7776Ae8a16DF6cFA8B97Bc30909a88a0eE1d92a3) | [`0x99f21234…`](https://atlantic.pharosscan.xyz/tx/0x99f21234f9664d535ea9cebe90fd46fb4a8bf828007dff25e8907b6fb6bb10d9) | A | only A's slot changed; slot 0 and C's slot unchanged | `sharded-A` |
| | [`0xe01a5b87…`](https://atlantic.pharosscan.xyz/tx/0xe01a5b879275604f4eb82234bb74ab0e4c28004c3b98a2603aca0b0d3efab3a3) | C | only C's slot changed; slot 0 and A's slot unchanged | `sharded-C` |
| RuleBreakerSponsor [`0x0D46…6cCD`](https://atlantic.pharosscan.xyz/address/0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD) | [`0xaa8e975a…`](https://atlantic.pharosscan.xyz/tx/0xaa8e975a8884f526656bee2380d886253b1791e91c653e52b10bd12ec7887f3c) / [`0xf7f090f4…`](https://atlantic.pharosscan.xyz/tx/0xf7f090f465fc0eac2eeccb99bca57caa523a4c3446352cbde5a231e2da78c229) | A / C | slots 0 and 1 changed by both | `rulebreaker-A/C` |

Lanes: `check` HotSlot ⛔ SERIALIZED ([report](evidence/lanes-hotslot-sponsor.md)) → Sharded ✅ PARALLEL-SAFE ([report](evidence/lanes-sharded-sponsor.md));
`audit` HotSlot ⛔ FAIL → Sharded ✅ PASS ([audit-hotslot.md](evidence/audit-hotslot.md), [audit-sharded.md](evidence/audit-sharded.md)).

**2. Sponsor-policy audit of live sponsors (Category A: identity / call isolation, plus the kit's determinism rules).**
Each audit traces `willPay` for A, B and C (read-only; B's address is only *read*), runs a spoof probe (A describing B as
`ctx.sender`) and gasLimit / value probes. Every local trace returned exactly what the node's `eth_call` returned.

| Sponsor | Identity | Deterministic | External calls | Write set | Verdict |
|---|---|---|---|---|---|
| ChallengeSponsor | ✅ spoof declined | ✅ | ✅ none | ✅ per-sender | **PASS** ([report](evidence/audit-challenge.md)) |
| FaucetSponsor (public) | ✅ | ⛔ **TIMESTAMP** at pc 5717; one day later it writes a different value to the same per-sender slot | ✅ proxy only | ✅ per-sender | **FAIL** ([report](evidence/audit-faucet.md)) |
| RuleBreakerSponsor (fixture) | ⛔ spoof approved | ⛔ TIMESTAMP, NUMBER | ⛔ STATICCALL registry | ⛔ slots 0, 1 | **FAIL** ([report](evidence/audit-rulebreaker.md)) |

**3. Guarded send + quota-per-call finding (Category B: fee attribution / quota accounting).** `pharos-lanes send --sender A --broadcast`
twice, with the same call and only `maxFeePerGas` changed. Both outcomes matched the prediction ([send-guarded.md](evidence/send-guarded.md)).

| Tx | maxFeePerGas | Fee (payer paid) | A's balance Δ | A's quota Δ | Claim |
|---|---|---|---|---|---|
| [`0xb1460e3d…`](https://atlantic.pharosscan.xyz/tx/0xb1460e3d1cc1900b7fbbaa8a920d812a7d35b7054339276e4c9bbd539a7a95b2) | 10 gwei (`eth_gasPrice`, kit default) | 0.000034266 | 0 | **−0.00053477** | `send-10gwei` |
| [`0x2bd413f5…`](https://atlantic.pharosscan.xyz/tx/0x2bd413f58d9170860dec53aff007502a4b88c265d4630295dbbf47553b51c880) | 2 gwei (2 × baseFee, Lanes default) | 0.000034266 | 0 | **−0.000106954** | `send-2gwei` |

Same fee, 5× less quota: a 0.02 PROS budget covers ~37 calls at 10 gwei and ~187 at 2 gwei.

## Additional read-only evidence: exact quota edges and the kit guard (v0.5.0)

Nothing below was sent. Every row is an `eth_call` at a pinned block.

**Exact quota edges (Category B: quota accounting).** `pharos-lanes edge` calls ChallengeSponsor's `willPay` as the
sender, with `checkPayment` giving the reason:

| Sender | Edge | gasLimit × maxFeePerGas = reserve | willPay |
|---|---|---|---|
| A, B | gas cap | 300000 × 1 wei | ✅ true |
| A, B | gas cap + 1 | 300001 × 1 wei | ⛔ false (`GasLimitTooHigh`) |
| B | reserve = remaining budget | 296875 × 31.88288 gwei = 9465230000000000 wei | ✅ true |
| B | reserve = remaining budget **+ 1 wei** | 194899 × 48.564795099 gwei = 9465230000000001 wei | ⛔ false (`InsufficientBudget`) |
| A | reserve = remaining budget | 256000 × 69.758890625 gwei = 17858276000000000 wei | ✅ true |
| C | any | (zero budget) | ⛔ false (`InsufficientBudget`) |

This pins the quota rule exactly: **approve iff gasLimit ≤ 300000 and gasLimit × maxFeePerGas ≤ remaining**, with
equality approved. Reports: [edge-a.md](evidence/edge-a.md), [edge-b.md](evidence/edge-b.md), [edge-c.md](evidence/edge-c.md).
`npm run reproduce` re-runs `edge` for A and C.

**The kit's Track 2 guard vs `pharos-lanes/kit` ([kit-guard-compare.md](evidence/kit-guard-compare.md)).** The two
guards were given the same inputs on the live chain. The kit guard refuses every ChallengeSponsor call with
`SPONSORED_ESTIMATE_FAILED`, because it estimates without the sponsor's gas ceiling. The Lanes drop-in approves A and
B, and refuses `run(0)` (target revert) and C (declined) with the specific reason. The kit's own Track 3 agent loop
runs unchanged on the drop-in, with only its import line changed.

## Fee attribution method

For every boundary transaction we report, independently of shared vault balance noise:

1. **Who was charged**: the sender's balance at N-1 vs N. Zero delta ⇒ the payer bore the fee.
2. **What was charged**: `receipt.gasUsed × receipt.effectiveGasPrice`, the amount `SponsorRegistry`
   settles at block end.
3. **What quota was consumed**: `remainingBudgetWei(sender)` at N-1 vs N, which equals the upfront
   reservation `gasLimit × maxFeePerGas` taken inside `willPay` (gasUsed is unknown there, and unused
   gas is not refunded to the quota). Reservation ≥ actual fee; the difference is explained per tx.
4. **Which policy decision**: presence of the `QuotaReserved(sender, nonce, reserved, remaining)` log
   (approved) vs. its absence with unchanged budget (declined), cross-checked with `checkPayment`.
5. **Which storage was written**: Lanes' N-1 → N slot diff, showing only the sender's own slot moved.

Applied per tx in the table above. Reservation always equals `gasLimit × maxFeePerGas` (10 gwei), while
the fee charged is `gasUsed × 1 gwei`. The gap is quota consumed but not spent. For A's tx 4 that is
0.0015 reserved versus 0.000034233 paid, which is why Lanes' preflight warns on gasLimit and maxFee bloat.

## Reproduction

```bash
git clone https://github.com/hackid02/pharos-lanes && cd pharos-lanes
npm ci && npm test                 # build + 36 offline tests (incl. 6 contract tests on an in-memory EVM)
npm run reproduce                  # ≈5 min: tests + 13 claims + checks + 5 audits + preflights + edges + watch → 16/16
npx pharos-lanes verify evidence/claims.json                          # every on-chain claim in this file, re-derived (exit 0)
npx pharos-lanes attribute 0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c,0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8,0x83685dae613c58f0046c4ff926331729b37f764c7ab2f55d25e6a98a4ace808d
cp .env.example .env               # reviewer fills PRIVATE_KEY_A/B/C (only used to derive addresses)
npx pharos-lanes check --senders A,B,C --env .env                     # ChallengeSponsor
npx pharos-lanes check --senders A,B,C --env .env \
  --sponsor 0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA --history 0 \
  --tx 0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d,0xecce05b664ae6c5430b16546cc6b9eab1d59ff05c949cdea77f5ded9ba5f7e92
node scripts/snapshot.cjs reviewer .env
```

All Lanes checks are read-only (`eth_call`, `eth_createAccessList`, `eth_getStorageAt`, `eth_getLogs`, receipts).
No keys are needed: every command also takes plain addresses. Or open the [inspector](https://hackid02.github.io/pharos-lanes/) and press **Verify all claims**.

## Secret hygiene

No private keys are committed: `*.env` and `.env` are gitignored, and every tracked file was scanned
against the three cohort keys before each push (0 matches).

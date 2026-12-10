# Submission Proof — pharos-lanes (Track 2: preflight tool)

> **Status: DRAFT.** Sections marked **PENDING** need ChallengeSponsor budgets for cohort_111
> (not granted as of block 34329424, 2026-12-10 15:18 UTC). Everything else is final and reproducible.

- **Team**: cohort_111 · GitHub [hackid02](https://github.com/hackid02)
- **Track**: 2 — Preflight tool / SDK
- **Repo**: https://github.com/hackid02/pharos-lanes · commit: *(final hash recorded at submission)*
- **Package**: [`pharos-lanes` on npm](https://www.npmjs.com/package/pharos-lanes) — `npx pharos-lanes check --senders …`
- **Environment**: Pharos Atlantic testnet, chain ID `688689`, public RPC `https://atlantic.dplabs-internal.com`

## Summary

Lanes is a read-only preflight tool that shows, before signing, which storage slots a sponsored
transaction touches for each sender — in the sponsor's `willPay` frame and in the target call — and
whether those senders' transactions can execute in parallel on Pharos. It proves which slots are
actually *written* by diffing storage at block N-1 → N around real transactions, and flags any slot
shared between senders that would serialize them; it caught a deliberately "hot-slot" sponsor on-chain.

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
| Initial (before boundary txs) | **PENDING** | | | | `evidence/snapshot-initial.json` |
| After boundary txs | **PENDING** | | | | `evidence/snapshot-final.json` |

Each snapshot records balance, nonce, and `ChallengeSponsor.remainingBudgetWei` for A/B/C at one
stated block height (`node scripts/snapshot.cjs <label>`).

## Boundary 1 — Per-sender quota isolation & fee attribution (Category B, on-chain) — **PENDING**

**Claim.** ChallengeSponsor's `willPay` writes only the sender's own `remainingBudgetWei` slot. A
sponsored `run(1)` from A reduces A's budget by exactly the reservation, leaves B's budget unchanged,
and the fee is borne by the payer, not A.

**Lanes prediction (before sending)** — `pharos-lanes check --senders A,B --env .env`:
A and B share only slot `0x…01` of ChallengeSponsor (read-only); A's budget slot
`0x9bb928ce…67b0` and B's budget slot `0x7149272b…b2f0` are per-sender → parallel-safe.
See [evidence/lanes-challenge-sponsor.md](evidence/lanes-challenge-sponsor.md).

**On-chain verification** (to fill): tx hash · block N · `remainingBudgetWei(A)` and `(B)` at N-1 and N ·
A's balance at N-1 and N · `QuotaReserved` log · `gasUsed × effectiveGasPrice`.

| Reading | Block N-1 | Block N | Δ |
|---|---|---|---|
| `remainingBudgetWei(A)` | | | = −reserve (`gasLimit × maxFeePerGas`) |
| `remainingBudgetWei(B)` | | | 0 |
| A balance | | | 0 (sponsor paid) |
| Storage slot A `0x9bb928ce…` | | | written |
| Storage slot B `0x7149272b…` | | | unchanged |

## Boundary 2 — Unauthorized sender is declined (Category A) — preflight ✅, on-chain **PENDING**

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

Reproduce: `npm run probe` or `npx pharos-lanes check --senders <C address>`.

**On-chain** (to fill): C's spoof attempt via kata 01 → included, declined (no `QuotaReserved`
log, budgets unchanged), with the fee bearer stated from C's balance delta.

## Account B clean control — **PENDING**

One sponsored `run(1)` from B: status 1, B's balance delta 0, `QuotaReserved` for B.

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

*(Numbers filled in per tx once Boundary 1, Boundary 2 and the B control are on-chain.)*

## Reproduction

```bash
git clone https://github.com/hackid02/pharos-lanes && cd pharos-lanes
npm ci && npm test                 # build + unit tests (serialized / at-risk / safe cases)
cp .env.example .env               # reviewer fills PRIVATE_KEY_A/B/C (only used to derive addresses)
npx pharos-lanes check --senders A,B,C --env .env                     # ChallengeSponsor
npx pharos-lanes check --senders A,B,C --env .env \
  --sponsor 0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA --history 0 \
  --tx 0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d,0xecce05b664ae6c5430b16546cc6b9eab1d59ff05c949cdea77f5ded9ba5f7e92
node scripts/snapshot.cjs reviewer .env
```

All Lanes checks are read-only (`eth_call`, `eth_createAccessList`, `eth_getStorageAt`, `eth_getLogs`).

## Secret hygiene

No private keys are committed: `*.env` and `.env` are gitignored, and every tracked file was scanned
against the three cohort keys before each push (0 matches).

# pharos-lanes

[![npm](https://img.shields.io/npm/v/pharos-lanes)](https://www.npmjs.com/package/pharos-lanes)
[![CI](https://github.com/hackid02/pharos-lanes/actions/workflows/ci.yml/badge.svg)](https://github.com/hackid02/pharos-lanes/actions/workflows/ci.yml)
[![Inspector](https://img.shields.io/badge/live-Lanes%20Inspector-0f766e)](https://hackid02.github.io/pharos-lanes/)

**Preflight, parallel-safety, fee attribution and proof verification for sponsored (`0x53`) transactions on Pharos Atlantic** (chain 688689).

> **One line of sponsor code can serialize every sponsored tx on Pharos.** A policy that bumps a global counter in
> `willPay` puts every sender in a single queue and gives up Pharos' parallel execution. Lanes is the only tool in this
> challenge that **measures** a sponsor's storage footprint and **proves** which slots are written. We deployed such a
> sponsor and Lanes catches it on-chain: [verified contract](https://atlantic.pharosscan.xyz/address/0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA),
> [evidence](evidence/lanes-hotslot-sponsor.md).

### ▶ [Open the Lanes Inspector](https://hackid02.github.io/pharos-lanes/)

The same library in your browser against the public RPC, with one-click samples. Read-only: it asks for addresses, never keys.

[![Lanes Inspector: a serialized sponsor, with a shared written slot crossing every sender's lane](docs/inspector-serialized.png)](https://hackid02.github.io/pharos-lanes/)

> Build Gasless on Pharos — **Track 2 (preflight tool / SDK)**. Proof: [SUBMISSION_PROOF.md](SUBMISSION_PROOF.md).

## Try it in 60 seconds

No clone, no keys:

```bash
npx pharos-lanes preflight --sender 0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4         # 13 checks → GO / WARN / BLOCK
npx pharos-lanes check --sponsor 0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA \
  --senders 0x53F494772e05f3E967ca8d739f6395D76cD43B3A,0x03582AC4EFc6603D419700d297664E9a7B440d13 --history 0 \
  --tx 0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d                  # ⛔ SERIALIZED (exit 2)
npx pharos-lanes attribute 0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c   # ⛔ declined: the SENDER paid
```

Then re-check every claim in our proof against the chain:

```bash
git clone https://github.com/hackid02/pharos-lanes && cd pharos-lanes && npm ci
npx pharos-lanes verify evidence/claims.json        # ✅ 7/7 claims hold (exit 0), or exit 6 on any mismatch
```

## What we found on Atlantic

| # | Finding | Proof |
|---|---|---|
| 1 | A sponsor that bumps a global counter **serializes every sender**. Lanes proves the shared write from storage at N-1 → N | [lanes-hotslot-sponsor.md](evidence/lanes-hotslot-sponsor.md), claims `hotslot-A`, `hotslot-C` |
| 2 | ChallengeSponsor and FaucetSponsor are **parallel-safe**: their shared slots are read-only and each sender writes only its own budget slot | [lanes-challenge-sponsor.md](evidence/lanes-challenge-sponsor.md), [lanes-faucet-sponsor.md](evidence/lanes-faucet-sponsor.md) |
| 3 | The gas-price refusal is **`errcode: 165`** on Atlantic. The starter kit's table says 160. Confirmed two ways: a raw `0x53` send and the node's own sponsored `eth_call` | [errcode-probe-gasprice.json](evidence/errcode-probe-gasprice.json), [preflight-gasprice-165.md](evidence/preflight-gasprice-165.md) |
| 4 | A **declined** `0x53` receipt still has `payer: <sponsor>` even though the sender paid. Never attribute fees from that field | [attribution.md](evidence/attribution.md) (tx `0xb82510ae…`) |
| 5 | Quota is reserved as `gasLimit × maxFeePerGas` and **not refunded**. A's `run(0)` used 0.000034 PROS of gas but cost 0.0015 PROS of quota (**44×**) | claim `B1+B2-a-revert` |

## Commands

| Command | Question it answers | Exit codes |
|---|---|---|
| `preflight --sender <addr>` | Should I sign this sponsored tx? | `0` GO · `3` WARN · `4` BLOCK |
| `check --senders <a,b,…>` | Will my users share a lane? | `0` safe / at-risk · `2` SERIALIZED |
| `attribute <tx>[,<tx>…]` | Who **really** paid for a mined tx? | `0` · `5` if any is UNRESOLVED |
| `verify [claims.json]` | Do these committed claims still hold on-chain? | `0` all hold · `6` mismatch |

Every command also takes `--json` and `--md`. Senders can be addresses, or `A`,`B`,`C` with an env file of
`PRIVATE_KEY_A/B/C` (`--env`). Keys are only used to derive addresses and are never sent or printed.

### `preflight` — 13 checks before you sign

```
  ✅ Sender activated  nonce 2, balance 0.01991126 PROS
  ✅ Gas-price cap     10.0 gwei ≤ payer cap 20.0 gwei
  ✅ Sponsor decision  willPay → true — checkPayment: Approved, remaining 0.02 PROS
  ⛔ Target call       reverts: ZeroInput() 0xaf458c07 — the sponsor WOULD approve, so this burns
                       0.0015 PROS of quota and the payer pays gasUsed for nothing
  ℹ️  Node simulation   the node's sponsored eth_call fails too (ZeroInput() 0xaf458c07) — agrees with the failures above

Verdict: ⛔ BLOCK — do not send: it would be rejected, declined (sender pays), or burn quota for nothing.
```

| # | Check | Catches |
|---|---|---|
| 1 | Chain | wrong RPC |
| 2 | Sender activated | `0x53` from an account that doesn't exist yet |
| 3 | Payer type | EOA payer (needs a payer signature) vs contract payer |
| 4 | Fee floor | `maxFeePerGas` below base fee |
| 5 | Payer exit | `TX_SPONSOR_WITHDRAW_PENDING` |
| 6 | Gas-price cap | `TX_SPONSOR_GASPRICE_TOO_HIGH` (**errcode 165** on Atlantic), unregistered payer (cap 0) |
| 7 | Water level | `TX_SPONSOR_BELOW_WATER_LEVEL`, estimated as `cap × 2e10` gas |
| 8 | Gas sizing | out-of-gas (still burns quota) and `gasLimit` bloat (over-reserves quota); recommends `estimate × 1.2` |
| 9 | Sponsor decision | `willPay` as the real sender, plus the sponsor's `checkPayment` reason when it has one |
| 10 | Quota headroom | budget vs reservation, calls left (`remainingBudgetWei` sponsors) |
| 11 | Target call | revert + decoded reason, and whether the sponsor would still charge for it |
| 12 | **Node simulation** | `eth_call` with `payer`/`payerData`: the node itself runs `willPay` + the call. Flags any disagreement with checks 5–11 |
| 13 | **Parallel safety** | shared written slots vs peers and real txs through the sponsor |

### `check` — will my users share a lane?

```
Slots
  0x0d53…90fa 0x…0             sponsor  shared      written     all/many
  0x0d53…90fa 0x05e5e1…617f    sponsor  per-sender  written     A
  0x0d53…90fa 0xcf866f…751f    sponsor  per-sender  written     C

Verdict: ⛔ SERIALIZED — senders share a slot that is written; their txs will run one after another.
```

### `attribute` — who really paid?

The receipt's `payer` field names the sponsor even on declined txs, so Lanes decides from state instead: the
sender's balance and nonce at N-1 vs N, `gasUsed × effectiveGasPrice`, and the sponsor's quota. If the numbers fit
neither "the sender paid" nor "the payer paid" (another tx or transfer in the same block), it reports
**UNRESOLVED** and does not guess.

| Tx | Outcome | Fee bearer | Fee | Sender Δ | Quota Δ |
|---|---|---|---|---|---|
| [`0xb82510ae…`](https://atlantic.pharosscan.xyz/tx/0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c) C, zero quota | declined | **sender** | 0.00002912 | −0.00002912 | 0 |
| [`0x72858538…`](https://atlantic.pharosscan.xyz/tx/0x7285853890d6a5fe00f6686747d679bfe61a8527c98238459cf4ea5ef3957891) A, gasLimit over cap | declined | **sender** | 0.000028318 | −0.000028318 | 0 |
| [`0x6ddfe86f…`](https://atlantic.pharosscan.xyz/tx/0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8) B control | sponsored | **payer** | 0.000034266 | 0 | −0.00053477 |
| [`0x83685dae…`](https://atlantic.pharosscan.xyz/tx/0x83685dae613c58f0046c4ff926331729b37f764c7ab2f55d25e6a98a4ace808d) A `run(0)` | sponsored, reverted | **payer** | 0.000034233 | 0 | −0.0015 |
| [`0x08ef0c00…`](https://atlantic.pharosscan.xyz/tx/0x08ef0c0025abd1c3b49e422c37407298ae0d2507b0fe75cee2bb343a31cb9d31) A direct `willPay` | direct | **sender** | 0.00002995 | −0.00002995 | — |

### `verify` — don't trust our proof, re-derive it

[`evidence/claims.json`](evidence/claims.json) holds every on-chain claim from [SUBMISSION_PROOF.md](SUBMISSION_PROOF.md)
in machine-checkable form: receipt status, fee bearer, exact fee, balance and quota deltas, and named storage slots
that must or must not change between N-1 and N. `verify` reads all of it from the chain, and
[CI runs it on every push](.github/workflows/ci.yml). Result: [evidence/verify.md](evidence/verify.md).

## Use it as a gate

- **CI:** [`examples/github-actions/preflight-gate.yml`](examples/github-actions/preflight-gate.yml) fails a PR when a sponsored call would BLOCK, or when the sponsor serializes senders, and posts the report to the job summary.
- **Relayer middleware:**

```js
import { LanesProvider, preflight, attribute } from 'pharos-lanes';

const p = new LanesProvider('https://atlantic.dplabs-internal.com');   // retries transient RPC errors
const r = await preflight(p, { sender, sponsor, target, data });
if (r.verdict === 'BLOCK') throw new Error(r.checks.filter(c => c.status === 'fail').map(c => c.detail).join('; '));
// sign with r.plan.gasLimit and r.plan.maxFeePerGas … then, after mining:
const a = await attribute(p, txHash);   // a.feeBearer: 'payer' | 'sender' | 'UNRESOLVED'
```

Also exported: `footprint`, `writeEvidence`, `analyze`, `verifyClaims`, `encodeWillPay`, `REJECTIONS`.

## Why parallel safety matters

From the starter kit's own sponsored-tx skill: *"Pharos executes transactions in parallel and detects
conflicts per contract address and storage slot. Every slot `willPay` touches joins that transaction's
read/write set … When several transactions write the same slot … every transaction sponsored by that payer
is then serialised"*, and *"`totalSponsored += 1; // one line removes all parallelism`"*. The pool runs
`willPay` at admission precisely *"to infer read/write sets"*. Lanes measures that same footprint, so you
find the hot slot before your users do.

[`contracts/HotSlotSponsor.sol`](contracts/HotSlotSponsor.sol) ([verified on pharosscan](https://atlantic.pharosscan.xyz/address/0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA)) is a deliberately bad policy: it checks
`ctx.sender == msg.sender` correctly, but bumps a global `totalSponsored` counter on every approval, which is the
skill's "don't do this" example. It was deployed and exercised with two direct `willPay` calls (see
[deployments/hotslot-688689.json](deployments/hotslot-688689.json)). Lanes proves the shared write from the
storage diff and flags every sender pair. Reproduce: `node scripts/deploy-hotslot.cjs .env`.

## Live results (Atlantic, Dec 10 2026)

| Scenario | Verdict | Report |
|---|---|---|
| B → FaucetSponsor `run(1)`, peers A, C | ✅ GO | [preflight-go.md](evidence/preflight-go.md) |
| A → `run(0)`: sponsor approves, target reverts | ⛔ BLOCK: would burn 0.0015 PROS of quota | [preflight-revert-trap.md](evidence/preflight-revert-trap.md) |
| C → ChallengeSponsor (zero quota) | ⛔ BLOCK: `InsufficientBudget`, sender would pay | [preflight-c-declined.md](evidence/preflight-c-declined.md) |
| A with `gasLimit` 300000 | ⚠️ WARN: 3.28× recommended, wastes 0.0021 PROS of quota per tx | [preflight-gas-bloat.md](evidence/preflight-gas-bloat.md) |
| A at 25 gwei (cap 20) | ⛔ BLOCK: errcode 165, and the node agrees | [preflight-gasprice-165.md](evidence/preflight-gasprice-165.md) |
| Boundary txs predicted **before** sending | 5/5 matched the receipts | [boundary-verification.md](evidence/boundary-verification.md) |

| Sponsor | Shared slots | Verdict | Report |
|---|---|---|---|
| ChallengeSponsor `0xfa21…431B` | 1, read-only | ✅ parallel-safe | [lanes-challenge-sponsor.md](evidence/lanes-challenge-sponsor.md) |
| FaucetSponsor `0x0873…1356` (proxy) | 2, read-only (incl. EIP-1967 impl slot) | ✅ parallel-safe | [lanes-faucet-sponsor.md](evidence/lanes-faucet-sponsor.md) |
| HotSlotSponsor `0x0d53…90fA` (our fixture) | 1, **written** (global counter) | ⛔ serialized | [lanes-hotslot-sponsor.md](evidence/lanes-hotslot-sponsor.md) |

## How it works

Everything is read-only (`eth_call`, `eth_estimateGas`, `eth_createAccessList`, `eth_getStorageAt`, `eth_getLogs`, receipts).

1. **Sponsor decision.** `willPay(ctx)` is called *as the sender*, the same `msg.sender` the node uses in the
   sponsor frame, with the exact context the tx would carry. ChallengeSponsor-style `checkPayment` gives the reason.
2. **Node cross-check.** The same tx goes through `eth_call` with `payer`/`payerData`, so the node runs the whole
   sponsored flow itself. It returns the same `errcode` strings the RPC would (for example 165).
3. **Registry state.** `SponsorRegistry.lockedBalanceOf / maxGasPriceOf / withdrawalOf` for the pre-inclusion rejections.
4. **Gas.** A sponsored `eth_estimateGas` (with `payer`, so `willPay`'s own gas is included) + 20%, like the kit.
5. **Footprint.** `eth_createAccessList` on `willPay` as the sender returns the sponsor's touched slots, even
   when the sponsor **declines**. The target call gets its own access list.
6. **Write evidence.** Access lists don't separate reads from writes, and `debug_traceCall` / `eth_simulateV1`
   are blocked on the public RPC. So Lanes finds real sponsored txs (sponsor logs, or `--tx`), replays their
   footprint at block N-1, and diffs every touched slot between N-1 and N. A changed value proves a write.
7. **Verdict.** Slots touched by more than one sender are *shared*. Sharing a written slot serializes.
8. **Attribution.** The fee bearer comes from the sender's balance and nonce at N-1 vs N against the two possible
   explanations, never from the receipt's `payer` label.

## Limits

- Water level is estimated (~2e10 gas × the payer's cap, per organizer figures). Exact block parameters may differ.
  Its errcode (164 reported by other teams, 159 in the kit) is not verified by us; Lanes reports the name.
- A slot rewritten with the same value looks unchanged in a storage diff.
- `inferred-written` per-sender slots were proven written for *other* senders, not yet for this one.
- Replays at N-1 can fail for senders that weren't activated yet. Those txs are skipped.
- Checks reflect the latest block. A tx landing first can change the outcome.

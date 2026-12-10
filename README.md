# pharos-lanes

[![npm](https://img.shields.io/npm/v/pharos-lanes)](https://www.npmjs.com/package/pharos-lanes)

**Preflight and parallel-safety checks for sponsored (`0x53`) transactions on Pharos Atlantic** (chain 688689).

A sponsored tx can go wrong in ways that cost real quota or gas, and most are invisible until after you send:

- the RPC rejects it (payer below water level, gas-price cap exceeded, payer exiting);
- the sponsor **declines** it — the tx is still included and **the sender pays the gas**;
- the sponsor approves but the **target reverts** — quota is burned and the payer pays for nothing;
- `gasLimit` is padded — `willPay` reserves `gasLimit × maxFeePerGas` and refunds never restore quota;
- the sponsor's policy writes a shared slot — every tx through it is **serialized**, killing Pharos' parallelism.

`pharos-lanes preflight` checks all of these **before you sign**, read-only, in one command.
`pharos-lanes check` goes deep on the last one across many senders.

> Build Gasless on Pharos — Track 2 (preflight tool / SDK).

![pharos-lanes output on Atlantic](docs/demo.svg)

## Quick start

```bash
npx pharos-lanes preflight --sender 0xYourAddress                       # ChallengeSponsor + ReferenceApp run(1)
npx pharos-lanes preflight --sender 0xYou --sponsor 0xSponsor --target 0xApp --data 0x…
npx pharos-lanes check --senders 0xAddr1,0xAddr2                        # parallel safety across senders
```

With an env file holding `PRIVATE_KEY_A/B/C`, use `A`, `B`, `C` as senders (`--env .env`). Keys are only used
to derive addresses — never sent or printed.

### `preflight` — should I send this?

```
Preflight  sender A 0x53F494772e05f3E967ca8d739f6395D76cD43B3A
           sponsor 0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356 · block 34331011

  ✅ Sender activated  nonce 2, balance 0.01991126 PROS
  ✅ Gas-price cap     10.0 gwei ≤ payer cap 20.0 gwei
  ✅ Water level       locked 999.96934435 PROS ≥ ~400.0 PROS needed at a 20.0 gwei cap
  ✅ Sponsor decision  willPay → true
  ⛔ Target call       reverts: ZeroInput() 0xaf458c07 — the sponsor WOULD approve, so this burns
                       0.0015 PROS of quota and the payer pays gasUsed for nothing

Verdict: ⛔ BLOCK — do not send: it would be rejected, declined (sender pays), or burn quota for nothing.
```

| # | Check | Catches |
|---|---|---|
| 1 | Chain | wrong RPC |
| 2 | Sender activated | `0x53` from an account that doesn't exist yet |
| 3 | Payer type | EOA payer (needs payer signature) vs contract payer |
| 4 | Fee floor | `maxFeePerGas` below base fee |
| 5 | Payer exit | `TX_SPONSOR_WITHDRAW_PENDING` (161) |
| 6 | Gas-price cap | `TX_SPONSOR_GASPRICE_TOO_HIGH` (160), unfunded payer |
| 7 | Water level | `TX_SPONSOR_BELOW_WATER_LEVEL` (159), estimated from the payer's cap |
| 8 | Gas sizing | out-of-gas (still burns quota) and `gasLimit` bloat (over-reserves quota) — recommends `estimate × 1.2` |
| 9 | Sponsor decision | `willPay` as the real sender, plus the sponsor's `checkPayment` reason when it has one |
| 10 | Quota headroom | budget vs reservation, calls left (`remainingBudgetWei` sponsors) |
| 11 | Target call | revert + decoded reason, and whether the sponsor would still charge for it |
| 12 | Parallel safety | shared written slots vs peers and real txs through the sponsor |

Exit code `0` GO · `3` WARN · `4` BLOCK — use it as a relayer / CI gate. `--json` and `--md` for machines and docs.

### `check` — will my users share a lane?

```
Slots
  0xfa21…431b 0x…1             sponsor  shared      read-only   all/many
  0xfa21…431b 0x9bb928…67b0    sponsor  per-sender  written     A
  0xfa21…431b 0x714927…b2f0    sponsor  per-sender  written     B

Verdict: ✅ PARALLEL-SAFE — senders touch no shared written slot; their txs can run in separate lanes.
```

Exit code `0` safe / at-risk · `2` serialized.

## Why parallel safety matters

From the starter kit's own sponsored-tx skill: *"Pharos executes transactions in parallel and detects
conflicts per contract address and storage slot. Every slot `willPay` touches joins that transaction's
read/write set … When several transactions write the same slot … every transaction sponsored by that payer
is then serialised"* — and *"`totalSponsored += 1; // one line removes all parallelism`"*. The pool runs
`willPay` at admission precisely *"to infer read/write sets"*. Lanes measures that same footprint, so you
find the hot slot before your users do.

## Live results (Atlantic, Dec 10 2026)

**Preflight** — reproducible decisions (inputs, decision, reason):

| Scenario | Verdict | Report |
|---|---|---|
| B → FaucetSponsor `run(1)`, peers A, C | ✅ GO | [evidence/preflight-go.md](evidence/preflight-go.md) |
| A → `run(0)`: sponsor approves, target reverts | ⛔ BLOCK — would burn 0.0015 PROS quota | [evidence/preflight-revert-trap.md](evidence/preflight-revert-trap.md) |
| C → ChallengeSponsor (zero quota) | ⛔ BLOCK — `InsufficientBudget`, sender would pay | [evidence/preflight-c-declined.md](evidence/preflight-c-declined.md) |
| A with `gasLimit` 300000 | ⚠️ WARN — 3.28× recommended, wastes 0.0021 PROS quota/tx | [evidence/preflight-gas-bloat.md](evidence/preflight-gas-bloat.md) |

**Parallel safety:**

| Sponsor | Shared slots | Verdict | Report |
|---|---|---|---|
| ChallengeSponsor `0xfa21…431B` | 1, read-only | ✅ parallel-safe | [evidence/lanes-challenge-sponsor.md](evidence/lanes-challenge-sponsor.md) |
| FaucetSponsor `0x0873…1356` (proxy) | 2, read-only (incl. EIP-1967 impl slot) | ✅ parallel-safe | [evidence/lanes-faucet-sponsor.md](evidence/lanes-faucet-sponsor.md) |
| HotSlotSponsor `0x0d53…90fA` (our fixture) | 1, **written** (global counter) | ⛔ serialized | [evidence/lanes-hotslot-sponsor.md](evidence/lanes-hotslot-sponsor.md) |

[`contracts/HotSlotSponsor.sol`](contracts/HotSlotSponsor.sol) ([verified on pharosscan](https://atlantic.pharosscan.xyz/address/0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA)) is a deliberately bad policy: it checks
`ctx.sender == msg.sender` correctly, but bumps a global `totalSponsored` counter on every approval — the
skill's "don't do this" example. It was deployed and exercised with two direct `willPay` calls (see
[deployments/hotslot-688689.json](deployments/hotslot-688689.json)); Lanes proves the shared write from the
storage diff and flags every sender pair. Reproduce: `node scripts/deploy-hotslot.cjs .env`.

## Library (relayer middleware)

```js
import { LanesProvider, preflight } from 'pharos-lanes';

const p = new LanesProvider('https://atlantic.dplabs-internal.com');   // retries transient RPC errors
const r = await preflight(p, { sender, sponsor, target, data });
if (r.verdict === 'BLOCK') throw new Error(r.checks.filter(c => c.status === 'fail').map(c => c.detail).join('; '));
// sign with r.plan.gasLimit and r.plan.maxFeePerGas
```

Also exported: `footprint`, `writeEvidence`, `analyze`, `encodeWillPay`.

## How it works

Everything is read-only (`eth_call`, `eth_estimateGas`, `eth_createAccessList`, `eth_getStorageAt`, `eth_getLogs`).

1. **Sponsor decision.** `willPay(ctx)` is called *as the sender* — the same `msg.sender` the node uses in the
   sponsor frame — with the exact context the tx would carry. ChallengeSponsor-style `checkPayment` gives the reason.
2. **Registry state.** `SponsorRegistry.lockedBalanceOf / maxGasPriceOf / withdrawalOf` for the pre-inclusion rejections.
3. **Gas.** Sponsored `eth_estimateGas` (with `payer`, so `willPay`'s own gas is included) + 20%, like the kit.
4. **Footprint.** `eth_createAccessList` on `willPay` as the sender returns the sponsor's touched slots — even
   when the sponsor **declines**. The target call gets its own access list.
5. **Write evidence.** Access lists don't separate reads from writes, and `debug_traceCall` / `eth_simulateV1`
   are blocked on the public RPC. Lanes finds real sponsored txs (sponsor logs, or `--tx`), replays their
   footprint at block N-1, and diffs every touched slot between N-1 and N. A changed value proves a write.
6. **Verdict.** Slots touched by more than one sender are *shared*; sharing a written slot serializes.

## Limits

- Water level is estimated (~2e10 gas × the payer's cap, per organizer figures); exact block parameters may differ.
- A slot rewritten with the same value looks unchanged in a storage diff.
- `inferred-written` per-sender slots were proven written for *other* senders, not yet for this one.
- Replays at N-1 can fail for senders that weren't activated yet; those txs are skipped.
- Checks reflect the latest block; a tx landing first can change the outcome.

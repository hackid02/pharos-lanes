---
name: pharos-lanes
description: Check Pharos sponsored (0x53) transactions and ISponsor.willPay sponsor contracts with the pharos-lanes CLI before anything is deployed, funded or signed. Audits a sponsor's willPay from an opcode trace (identity check, canonical true, no TIMESTAMP/NUMBER reads, no external calls, no hot slot that serializes every sender, gas cap, value), proves parallel safety from real storage writes, preflights one sponsored call (14 checks: activation, gas-price cap errcode 165, water level, payer exit, quota, target revert that would still burn quota, gasLimit bloat), finds exact quota edges, attributes who really paid for a mined tx, signs and sends with a guard, and monitors a sponsor pool. Use when the user writes or changes a sponsor contract, is about to deploy or fund one, sends sponsored/gasless transactions on Pharos Atlantic, sees a sponsored tx declined or reverted, asks who paid the gas, wants a CI gate for sponsored calls, or uses the starter kit's SponsoredPreflightGuard.
---

# pharos-lanes: check before you sponsor

`pharos-lanes` (npm) is a read-only diagnostic CLI and library for Pharos Atlantic (chain 688689) sponsored
transactions. Everything except `send --broadcast` is `eth_call` / `eth_createAccessList` / `eth_getStorageAt`
/ receipts: **it never sends a transaction unless you pass `--broadcast`.** Run it with `npx pharos-lanes <cmd>`.

Pair it with the starter kit's `pharos-sponsored-tx` skill: that skill says how sponsors must behave; this one
checks whether a deployed sponsor and a concrete call actually do.

## Safety rules for the agent

1. **Never print, log, or paste private keys.** Pass senders as addresses, or as names (`A`, `B`, `C`) that the CLI
   resolves from `PRIVATE_KEY_<NAME>` in an env file (`--env path`). Keys only derive addresses (and sign in `send`).
2. **Ask the user before any `send --broadcast`.** A broadcast costs real quota or gas and can't be undone. A dry run
   (`send` without `--broadcast`) is always fine.
3. **Only check sponsors and senders the user owns or the organizer published** (ChallengeSponsor, FaucetSponsor).
   Challenge rules forbid targeting other participants' wallets or sponsors.
4. Exit codes are the contract (below): branch on them, don't parse prose.

## Which command, when

| Situation | Command |
|---|---|
| Wrote or changed a sponsor contract (before funding it) | `audit --sponsor <addr> --senders <s1>,<s2>` |
| "Will my sponsor serialize all users?" | `check --sponsor <addr> --senders <s1>,<s2>,<s3>` |
| About to sign one sponsored call | `preflight --sender <addr|A> --sponsor <addr> --target <addr> --data <hex>` |
| "How much quota is left / what exactly gets declined?" | `edge --sender <addr|A> --sponsor <addr>` |
| A mined tx: who paid, was it declined, quota delta | `attribute <txhash>` |
| Sign + send with the guard, then verify the outcome | `send --sender A ... [--broadcast]` |
| Is the sponsor pool healthy / how long will it last | `watch --sponsor <addr> [--senders ...]` |
| Re-check committed evidence against the chain | `verify evidence/claims.json` |

Defaults: `--sponsor` ChallengeSponsor, `--target` ReferenceApp, `--data` `run(1)`, public RPC (override `--rpc` or
`$PHAROS_RPC_URL`). Add `--json` for machine output, `--md` for a Markdown report.

## Exit codes

| Command | 0 | Other |
|---|---|---|
| `preflight` | GO | 3 WARN, 4 BLOCK (do not send) |
| `audit` | PASS | 3 WARN, 4 FAIL (do not fund/deploy as-is) |
| `check` | parallel-safe or at-risk | 2 SERIALIZED |
| `edge` | edges behave as the stated rule | 7 otherwise |
| `send` | sent and prediction matched, or dry run | 4 refused/rejected, 8 outcome differed from prediction |
| `watch` | ok | 3 warn, 4 alert |
| `attribute` | resolved | 5 UNRESOLVED |
| `verify` | all claims hold | 6 mismatch |

## Recipes

**New sponsor contract.** Deploy to the testnet without funding it, then:

```bash
npx pharos-lanes audit --sponsor 0xYourSponsor --senders 0xAlice,0xBob
npx pharos-lanes check --sponsor 0xYourSponsor --senders 0xAlice,0xBob --history 0
```

Use two or more *approved* senders: shared writes are proven by two traces touching the same slot. Fix every ⛔:

- `write-set` / SERIALIZED: a slot every sender writes (`totalSponsored += 1`, a global nonce, a shared
  remaining-pool counter). Key state by `msg.sender` (mapping) and emit an event for totals.
- `deterministic`: willPay reads TIMESTAMP/NUMBER/etc., so the preview and execution can disagree. Meter in
  per-sender units that don't depend on the clock, or accept and document it.
- `external-calls`: willPay calls another contract, whose slots join every sponsored tx's read/write set.
- `identity`: willPay must check `ctx.sender == msg.sender`.

**Before signing.** Run `preflight`; only sign on exit 0 (or 3 after reading every ⚠️). The most expensive
mistakes it catches: the sponsor declines (the tx is still included and the **sender** pays), the target reverts
after approval (quota and payer gas are still burned), and gasLimit/maxFeePerGas over-reserving quota. Signing at
`eth_gasPrice` (10 gwei on Atlantic) reserves ~5–10× the quota of the 2 × baseFee Lanes uses, for the same fee.

**Starter-kit code.** Replace the kit's Track 2 guard with one import, keeping the same API:

```js
// import { SponsoredPreflightGuard } from '../02-preflight-guard/preflight_guard.mjs';
import { SponsoredPreflightGuard } from 'pharos-lanes/kit';
const guard = new SponsoredPreflightGuard(rpc, config);          // same args as the kit
const r = await guard.validateAndSign(wallet, { payer, to, data, value: 0n });
if (!r.approved) console.log(r.reason, r.detail, r.remediation); // e.g. SPONSOR_DECLINED, SPONSORED_SIMULATION_FAILED
else /* r.signed.raw, r.gasPlan.upfrontReserveWei, r.lanes (full report) */;
```

Pass `{ strict: true }` as the third argument to also refuse on WARN (e.g. a SERIALIZED or nondeterministic sponsor).

**After a tx is mined.** Don't trust `receipt.payer` (a declined tx names the sponsor too). Run
`attribute <hash>`: it compares the sender's balance and nonce at N-1 vs N and reports `feeBearer`
(`payer` / `sender` / `UNRESOLVED`) and the outcome (`sponsored-success`, `sponsored-target-revert`,
`declined-sender-paid`, …).

**CI.** `preflight` and `audit` exit non-zero on BLOCK/FAIL, so they gate a pipeline as-is. See
`examples/github-actions/preflight-gate.yml` in the repo.

## Limits

Traces cover the paths of the senders and calldata you pass. Checks reflect the latest block, so a tx landing first
can change the outcome. The water level is an estimate. Repo: https://github.com/hackid02/pharos-lanes (README "Limits").

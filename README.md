# pharos-lanes

[![npm](https://img.shields.io/npm/v/pharos-lanes)](https://www.npmjs.com/package/pharos-lanes)
[![CI](https://github.com/hackid02/pharos-lanes/actions/workflows/ci.yml/badge.svg)](https://github.com/hackid02/pharos-lanes/actions/workflows/ci.yml)
[![Inspector](https://img.shields.io/badge/live-Lanes%20Inspector-0f766e)](https://hackid02.github.io/pharos-lanes/)

**Preflight, sponsor-policy audit, parallel-safety, guarded send, pool monitoring and fee attribution for sponsored
(`0x53`) transactions on Pharos Atlantic** (chain 688689). CLI, library and browser Inspector.

> **One line of sponsor code can serialize every sponsored tx on Pharos.** A policy that bumps a global counter in
> `willPay` puts every sender in one queue and gives up parallel execution. Lanes **traces the deployed `willPay`
> opcode by opcode** (locally, cross-checked against the node, because `debug_traceCall` is blocked on the public RPC) and
> **proves** which slots it writes. It checks every rule in the starter kit's `SPONSOR_POLICY_NOTES` the same way:
> no clock reads, no external calls, identity, canonical `true`, gas cap. We deployed a bad sponsor and its fix, and the
> chain shows the flip: **SERIALIZED → PARALLEL-SAFE** ([before](https://atlantic.pharosscan.xyz/address/0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA) /
> [after](https://atlantic.pharosscan.xyz/address/0x7776Ae8a16DF6cFA8B97Bc30909a88a0eE1d92a3), both verified).

### ▶ [Open the Lanes Inspector](https://hackid02.github.io/pharos-lanes/)

The same library in your browser against the public RPC, with one-click samples. Read-only: it asks for addresses, never keys.

[![Lanes Inspector: a serialized sponsor, with a shared written slot crossing every sender's lane](docs/inspector-serialized.png)](https://hackid02.github.io/pharos-lanes/)

<details><summary>More screenshots: policy audit, who paid</summary>

![Policy audit of FaucetSponsor: FAIL on Deterministic, it reads TIMESTAMP and writes a different value a day later](docs/inspector-audit.png)

![Who paid: five boundary txs, two declined with the sender paying](docs/inspector-who-paid.png)

</details>

> Build Gasless on Pharos, **Track 2 (preflight tool / SDK)**. Proof: [SUBMISSION_PROOF.md](SUBMISSION_PROOF.md).

## For reviewers: criteria → evidence

| Criterion | What to look at | Re-check it yourself |
|---|---|---|
| **Boundary verification** (≥ 2, on-chain, Cat. A/B) | 3 boundaries + B control, each predicted by Lanes **before** sending, 5/5 matched: [SUBMISSION_PROOF.md](SUBMISSION_PROOF.md), [boundary-verification.md](evidence/boundary-verification.md) | `npx pharos-lanes verify evidence/claims.json` → 13/13 |
| Cat. A: identity / call isolation | C (zero quota) declined, **C paid**; A's gasLimit tamper declined, A paid; spoof probe in every `audit` | claims `B3-c-declined`, `B3b-a-tamper` |
| Cat. B: fee attribution / quota | Approved-but-reverted call still burns the **full reserve** (44× the gas); only the sender's own slot moves; `eth_gasPrice` signing burns **5×** the quota for the same fee | claims `B1+B2-a-revert`, `B-control`, `send-10gwei`, `send-2gwei` |
| Wallet-B control | One clean sponsored `run(1)`, payer paid, B's only tx | claim `B-control` |
| Exact quota edges (free, read-only) | ChallengeSponsor approves gasLimit 300000 and declines 300001; approves a reserve **exactly equal** to B's remaining budget and declines **1 wei more** ([edge-b.md](evidence/edge-b.md), [edge-a.md](evidence/edge-a.md), [edge-c.md](evidence/edge-c.md)) | `npx pharos-lanes edge --sender <addr>` |
| Initial snapshots + fee-attribution write-up | [snapshot-initial.json](evidence/snapshot-initial.json), [snapshot-final.json](evidence/snapshot-final.json), [attribution.md](evidence/attribution.md) | `npx pharos-lanes attribute <tx>` |
| **Practical usefulness** | 8 commands covering the whole loop: audit a sponsor → preflight → exact quota edges → guarded send → attribute → watch the pool. `npx`, no clone. **Drop-in for the kit's Track 2 guard** (one import; [kit vs Lanes, live](evidence/kit-guard-compare.md)), [agent skill](skills/pharos-lanes/SKILL.md), library, CI gate, browser Inspector | [Try it in 60 seconds](#try-it-in-60-seconds) |
| **Independent reproducibility** | One command re-derives every result from chain state: tests, 13 claims, 3 checks, 5 audits, 3 preflights, 2 exact-edge probes, watch | `npm run reproduce` → 16/16 ([last run](evidence/reproduce.md)) |
| Tests | **Foundry**: 21 Solidity tests (3 fuzz × 512 runs: any two senders conflict on HotSlot, never on Sharded; gas-cap boundary) + 5 **fork tests on live Atlantic** (deployed bytecode = source, live write sets, FaucetSponsor's clock dependence). **JS**: 46 tests, incl. 10 that run the contracts through `audit` / `edge` on an in-memory EVM and 6 for the kit drop-in | `forge test` · `npm run test:fork` · `npm test` · [CI](.github/workflows/ci.yml) runs all + `verify` + `reproduce` |
| No secrets | Keys only derive addresses (`--env`); nothing in the repo; Inspector never asks for keys | `git grep -i private_key` → names only |

## Try it in 60 seconds

No clone, no keys:

```bash
npx pharos-lanes audit --sponsor 0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356 \
  --senders 0x53F494772e05f3E967ca8d739f6395D76cD43B3A,0x03582AC4EFc6603D419700d297664E9a7B440d13       # ⛔ FaucetSponsor reads TIMESTAMP
npx pharos-lanes preflight --sender 0x53F494772e05f3E967ca8d739f6395D76cD43B3A                        # 14 checks → GO / WARN / BLOCK
npx pharos-lanes check --sponsor 0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA \
  --senders 0x53F494772e05f3E967ca8d739f6395D76cD43B3A,0x03582AC4EFc6603D419700d297664E9a7B440d13 --history 0   # ⛔ SERIALIZED (exit 2)
npx pharos-lanes attribute 0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c         # ⛔ declined: the SENDER paid
npx pharos-lanes watch --sponsor 0xfa219F1493D5ee63cEbC266327E40F0A299D431B                           # pool health + runway
```

Then re-derive **everything** we claim:

```bash
git clone https://github.com/hackid02/pharos-lanes && cd pharos-lanes && npm ci
npm run reproduce                    # ≈10 min, no keys, nothing sent → ✅ 16/16 reproduced
npm run reproduce -- --env .env      # + read-only preflight of YOUR OWN A/B/C (PRIVATE_KEY_A/B/C)
```

## What we found on Atlantic

| # | Finding | Proof |
|---|---|---|
| 1 | A sponsor that bumps a global counter **serializes every sender**. Lanes proves the shared write two independent ways: the `willPay` opcode trace (SSTORE slot 0 for every sender) and the storage diff N-1 → N of real txs. The fixed version (per-sender mapping + event) is parallel-safe | [audit-hotslot.md](evidence/audit-hotslot.md), [audit-sharded.md](evidence/audit-sharded.md), claims `hotslot-*`, `sharded-*` |
| 2 | **The public FaucetSponsor breaks the kit's own determinism rule:** its `willPay` executes `TIMESTAMP` (its *daily* allowance). Replayed one day later, it writes a different value to the same per-sender slot, so quota accounting depends on which block includes the tx. It is still parallel-safe (all writes per-sender). ChallengeSponsor passes every rule | [audit-faucet.md](evidence/audit-faucet.md), [audit-challenge.md](evidence/audit-challenge.md) |
| 3 | **`eth_gasPrice` is not the fee.** The kit signs at `max(eth_gasPrice, baseFee)` = 10 gwei, but the fee is `gasUsed × 1 gwei`. Quota is reserved at `gasLimit × maxFeePerGas` and never refunded, so the same call burns **5× the quota** at 10 gwei vs 2 gwei, for the identical fee. Lanes now signs at `2 × baseFee + tip` and warns otherwise | [send-guarded.md](evidence/send-guarded.md), claims `send-10gwei`, `send-2gwei` |
| 4 | An approved call whose target **reverts still burns the full reserve**: A's `run(0)` used 0.000034 PROS of gas but cost 0.0015 PROS of quota (**44×**) | claim `B1+B2-a-revert` |
| 5 | A **declined** `0x53` receipt still has `payer: <sponsor>` although the sender paid. Never attribute fees from that field | [attribution.md](evidence/attribution.md) |
| 6 | The gas-price refusal is **`errcode: 165`** on Atlantic (the kit's table says 160), confirmed by a raw `0x53` send and by the node's own sponsored `eth_call`. Other teams found this too | [errcode-probe-gasprice.json](evidence/errcode-probe-gasprice.json) |
| 7 | ChallengeSponsor sits **~10 PROS above its ~400 PROS water level** (2.5 % headroom). Fine at the burn we measured during our sends (~33,000 h runway), but a cap raise would stop it | `pharos-lanes watch` ([snapshot](evidence/send-guarded.md)) |
| 8 | **The kit's Track 2 `SponsoredPreflightGuard` refuses every ChallengeSponsor call**, good or bad, with `SPONSORED_ESTIMATE_FAILED`: it estimates gas without the sponsor's gas ceiling, so the node's default ceiling trips ChallengeSponsor's 300k cap (`GasLimitTooHigh`) and the sponsored estimate reverts. The kit's own `sponsored_step.mjs` passes the ceiling; the guard (and the Track 3 agent loop built on it) does not. `pharos-lanes/kit` is a one-import fix | [kit-guard-compare.md](evidence/kit-guard-compare.md) |

## Commands

| Command | Question it answers | Exit codes |
|---|---|---|
| `audit --sponsor <addr> --senders <a,b>` | Does this sponsor follow the kit's policy rules? (from an opcode trace, not source) | `0` PASS · `3` WARN · `4` FAIL |
| `preflight --sender <addr>` | Should I sign this sponsored tx? | `0` GO · `3` WARN · `4` BLOCK |
| `send --sender A [--broadcast]` | Preflight, sign exactly what was checked, send, and say who paid | `0` sent + matched · `4` refused · `8` prediction wrong |
| `check --senders <a,b,…>` | Will my users share a lane? | `0` safe / at-risk · `2` SERIALIZED |
| `watch --sponsor <addr> [--interval 30]` | Is the pool about to stop sponsoring? | `0` ok · `3` warn · `4` alert |
| `attribute <tx>[,<tx>…]` | Who **really** paid for a mined tx? | `0` · `5` if any is UNRESOLVED |
| `edge --sender <addr>` | Exactly where does the sponsor flip from yes to no? (gas cap, budget to the wei) | `0` edges match the rule · `7` not |
| `verify [claims.json]` | Do these committed claims still hold on-chain? | `0` all hold · `6` mismatch |

Every command takes `--json` and `--md` (`watch --interval --json` streams NDJSON). Senders can be addresses, or
`A`,`B`,`C` with an env file of `PRIVATE_KEY_A/B/C` (`--env`). Keys only derive addresses, except in `send`, which
signs locally. They are never sent or printed.

### `audit`: the kit's sponsor rules, checked against what the bytecode actually does

```
Audit  sponsor 0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD (RuleBreakerSponsor)
       trace A → approved: 2 SSTORE, 3 SLOAD, 668 opcodes, matches node
       trace C → approved: 2 SSTORE, 3 SLOAD, 668 opcodes, matches node

  ✅ trace-fidelity  2/2 local traces return exactly what the node returns
  ⛔ identity        spoof probe: A describing C as ctx.sender → APPROVED
  ⛔ deterministic   willPay executes TIMESTAMP (pc 297), NUMBER (pc 473)
  ⛔ external-calls  willPay makes STATICCALL 0x6971…f6c5 (SponsorRegistry)
  ⛔ write-set       slot 0, slot 1 written by the willPay of 2 different senders: PROVEN by execution
  ⚠️  gas-cap         gasLimit 30,000,000 is APPROVED: an inflated gasLimit burns quota
  ⚠️  value           a call carrying value 1 wei is APPROVED
```

How: `eth_createAccessList` gives the exact accounts and slots `willPay` touches. Lanes fetches that state at the same
block, runs `willPay` in a local EVM (ethereumjs, Cancun) with an opcode hook, and **requires the result to equal the
node's own `eth_call`**. A diverged trace is reported and never used. The hook sees every SSTORE (including same-value
rewrites and writes a decline rolls back, which still join the write set), every clock or block read and every call.
Proxies are handled: a DELEGATECALL into the implementation runs in the sponsor's own storage and is not an
external call. When `willPay` reads the clock, it is replayed one day later to show whether the decision, the slots or
the values change.

| Rule (SPONSOR_POLICY_NOTES) | ChallengeSponsor | FaucetSponsor | HotSlot (before) | Sharded (after) | RuleBreaker |
|---|---|---|---|---|---|
| Trust `msg.sender` (identity) | ✅ | ✅ | ✅ | ✅ | ⛔ |
| Canonical `true` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Deterministic (no clock / block reads) | ✅ | ⛔ TIMESTAMP | ✅ | ✅ | ⛔ |
| No external calls | ✅ | ✅ (proxy) | ✅ | ✅ | ⛔ |
| Don't serialise your payer | ✅ | ✅ | ⛔ slot 0 | ✅ | ⛔ slots 0, 1 |
| Cap `ctx.gasLimit` | ✅ | ✅ | ⚠️ | ✅ | ⚠️ |
| Decline value-bearing calls | ✅ | ⚠️ | ⚠️ | ✅ | ⚠️ |
| **Verdict** | **PASS** | **FAIL** | **FAIL** | **PASS** | **FAIL** |

Reports: [audit-challenge.md](evidence/audit-challenge.md) · [audit-faucet.md](evidence/audit-faucet.md) ·
[audit-hotslot.md](evidence/audit-hotslot.md) · [audit-sharded.md](evidence/audit-sharded.md) · [audit-rulebreaker.md](evidence/audit-rulebreaker.md)

### `preflight`: 14 checks before you sign

```
  ✅ Sender activated  nonce 7, balance 0.01972337 PROS
  ✅ Gas-price cap     2.0 gwei ≤ payer cap 20.0 gwei
  ✅ Sponsor decision  willPay → true, checkPayment: Approved, remaining 0.0185 PROS
  ⛔ Target call       reverts: ZeroInput() 0xaf458c07, the sponsor WOULD approve, so this burns quota for nothing
  ✅ Sponsor policy    willPay trace: deterministic, no external calls, 1 SSTORE / 2 SLOAD (matches the node)
  ✅ Parallel safety   PARALLEL-SAFE against 1 peer(s)
```

| # | Check | Catches |
|---|---|---|
| 1 | Chain | wrong RPC |
| 2 | Sender activated | `0x53` from an account that doesn't exist yet |
| 3 | Payer type | EOA payer (needs a payer signature) vs contract payer |
| 4 | Fee floor + **quota per call** | `maxFeePerGas` below base fee; **over 4 × baseFee** (each call burns N× the quota it costs) |
| 5 | Payer exit | `TX_SPONSOR_WITHDRAW_PENDING` |
| 6 | Gas-price cap | `TX_SPONSOR_GASPRICE_TOO_HIGH` (**errcode 165** on Atlantic), unregistered payer (cap 0) |
| 7 | Water level | `TX_SPONSOR_BELOW_WATER_LEVEL`, estimated as `cap × 2e10` gas |
| 8 | Gas sizing | out-of-gas (still burns quota) and `gasLimit` bloat; recommends `estimate × 1.2` |
| 9 | Sponsor decision | `willPay` as the real sender, plus the sponsor's `checkPayment` reason when it has one |
| 10 | Quota headroom | budget vs reservation, calls left (`remainingBudgetWei` sponsors) |
| 11 | Target call | revert + decoded reason, and whether the sponsor would still charge for it |
| 12 | Node simulation | `eth_call` with `payer`/`payerData`: the node runs `willPay` + the call itself, and any disagreement is flagged |
| 13 | **Sponsor policy** | opcode trace of this sender's `willPay`: clock reads / external calls make the preview unreliable |
| 14 | **Parallel safety** | shared written slots vs peers, the trace's exact write set, and real txs through the sponsor |

### `send`: the guard, in the signing path

```bash
pharos-lanes send --sender A --env .env              # dry run: preflight + signed tx hash, nothing sent
pharos-lanes send --sender A --env .env --broadcast  # sends only if preflight isn't BLOCK (--force to reproduce a boundary)
```

It signs **exactly** the plan preflight checked (gasLimit, maxFeePerGas; the mined hash equals the dry-run hash), waits
for the receipt, attributes it from state and compares the outcome with the prediction:
`✅ predicted sponsored-success, chain says sponsored-success`. The `0x53` encoder is ported from the starter kit
(Apache-2.0) and produces byte-identical raw txs (300/300 random txs checked).

### `watch`: the pool monitor

```
✅ block 34412917 · sponsor 0xfa219F1493D5ee63cEbC266327E40F0A299D431B
   locked 409.995409875 PROS · water ~400.0 (cap 20.0 gwei) · headroom 9.995409875
   last 1000 blocks (14 min): spent 0.000068532 PROS, 2 tx(s) with sponsor events · runway ~33302.5 h
   0x53F4…3B3A quota 0.017858276 PROS (~119 call(s))
```

Burn rate and runway come from chain history (`lockedBalanceOf` now vs `--window` blocks ago), so you get a rate on
the first run without waiting. Alerts: registry paused, no cap, exit pending, below water level, under 1 % headroom,
runway under 24 h, and senders out of quota. `--interval 30 --json` streams NDJSON for a dashboard or pager.

### `edge`: the exact point where the sponsor says no

Free `eth_call`s of `willPay` as the sender, all pinned to one block. It binary-searches the gas cap, then finds a
gasLimit × maxFeePerGas that equals the remaining budget **to the wei** (approved) and one that is 1 wei more (declined).
It also prints how many calls the budget covers at the recommended plan.

```
$ npx pharos-lanes edge --sender 0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4
  remaining budget 9465230000000000 wei (0.00946523 PROS)
  Gas cap
    ✅ gasLimit   300000 ×  0.000000001 gwei =               300000 wei → willPay true  (Approved)
    ⛔ gasLimit   300001 ×  0.000000001 gwei =               300001 wei → willPay false (GasLimitTooHigh)
  Budget (exact: reserve == remaining, then +1 wei)
    ✅ gasLimit   296875 ×     31.88288 gwei =     9465230000000000 wei → willPay true  (Approved)
    ⛔ gasLimit   194899 × 48.564795099 gwei =     9465230000000001 wei → willPay false (InsufficientBudget)
  At the recommended plan (gasLimit 53477, 2.0 gwei): 88 sponsored call(s) left
✅ Rule: approve iff gasLimit ≤ 300000 and gasLimit × maxFeePerGas ≤ remaining budget (equality approved, +1 wei declined)
```

### `check`, `attribute`, `verify`

- **`check`** lists every slot each sender touches, marks it shared or per-sender, and proves written vs read-only from
  the `willPay` trace and from real txs (storage N-1 → N). A shared written slot means `SERIALIZED`.
- **`attribute`** decides who paid from the sender's balance and nonce at N-1 vs N, the fee and the sponsor's quota,
  never from the receipt's `payer` label. If neither explanation fits, it says **UNRESOLVED** and does not guess.
- **`verify`** re-checks [`evidence/claims.json`](evidence/claims.json) (receipt status, fee bearer, exact fee, balance and
  quota deltas, named slots that must or must not change) against the chain. [CI runs it on every push](.github/workflows/ci.yml).

## Before → after: the hot slot, fixed

| | [HotSlotSponsor](contracts/HotSlotSponsor.sol) | [ShardedSponsor](contracts/ShardedSponsor.sol) |
|---|---|---|
| Metering | `totalSponsored += 1` (slot 0, global) | `usedBySender[msg.sender] += 1` + `emit Sponsored(...)` |
| Written slots, A and C | slot 0 (shared) + one each | one each, disjoint |
| `check` | ⛔ SERIALIZED (exit 2) | ✅ PARALLEL-SAFE |
| `audit` | ⛔ FAIL (write-set, no gas cap, no value check) | ✅ PASS |
| On-chain (direct `willPay` from A and C) | claims `hotslot-A/C`: slot 0 moves in both | claims `sharded-A/C`: only each sender's own slot moves |
| Explorer | [0x0d53…90fA](https://atlantic.pharosscan.xyz/address/0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA) ✔ verified | [0x7776…92a3](https://atlantic.pharosscan.xyz/address/0x7776Ae8a16DF6cFA8B97Bc30909a88a0eE1d92a3) ✔ verified |

[RuleBreakerSponsor](contracts/RuleBreakerSponsor.sol) ([0x0D46…6cCD](https://atlantic.pharosscan.xyz/address/0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD), verified)
breaks every rule on purpose, so each `audit` check has a live failing case. None of the three fixtures is funded as a
payer: they are only ever called directly. Deploy your own copies with `node scripts/deploy-fixtures.cjs .env`.

## Foundry on Atlantic

`forge test` runs the Solidity tests in [test/foundry](test/foundry). They use `vm.record` / `vm.accesses` to get
`willPay`'s write set, which is exactly the set of slots that joins a sponsored tx's write set on Pharos.

Forking Atlantic doesn't work out of the box: Foundry pins state with EIP-1898 `{"blockHash": …}` params, and the
Atlantic RPC rejects them (`PARAM_VERIFY_ERROR: failed to parse block hash or number`).
[`scripts/fork-proxy.mjs`](scripts/fork-proxy.mjs) is a zero-dependency local proxy that rewrites them to block
numbers, so `forge test --fork-url` and `anvil --fork-url` work against Atlantic. Any team can use it:

```bash
node scripts/fork-proxy.mjs 8546 &     # → http://127.0.0.1:8546
forge test --match-contract Fork --fork-url http://127.0.0.1:8546 --fork-block-number $(cast block-number --rpc-url https://atlantic.dplabs-internal.com)
npm run test:fork                      # the same, in one command
```

## Drop-in for the starter kit's Track 2 guard

Same constructor, same `validateAndSign()`, same result shape, so kit code (including `tracks/03-gasless-agent`)
works after changing one import:

```diff
- import { SponsoredPreflightGuard } from '../02-preflight-guard/preflight_guard.mjs';
+ import { SponsoredPreflightGuard } from 'pharos-lanes/kit';
  const guard = new SponsoredPreflightGuard(rpc, config);          // the kit's rpc + config, unchanged
  const r = await guard.validateAndSign(wallet, { payer, to, data, value: 0n });
  // r.approved → r.signed.raw, r.gasPlan, r.lanes (full preflight)   else r.reason, r.detail, r.remediation
```

Measured live on the same inputs ([kit-guard-compare.md](evidence/kit-guard-compare.md), dry runs, nothing sent;
reproduce with `node scripts/kit-compare.mjs --kit <starter-kit>`):

| Scenario | Kit guard | `pharos-lanes/kit` |
|---|---|---|
| A `run(1)` via ChallengeSponsor | refused: `SPONSORED_ESTIMATE_FAILED` | approved, signed (2 × baseFee: ~5× less quota per call) |
| A `run(0)`: target reverts | refused: `SPONSORED_ESTIMATE_FAILED` | refused: `SPONSORED_SIMULATION_FAILED`, `ZeroInput()` decoded, quota burn named |
| C: zero budget | refused: `SPONSORED_ESTIMATE_FAILED` | refused: `SPONSOR_DECLINED` (checkPayment: `InsufficientBudget`) |
| B control | refused: `SPONSORED_ESTIMATE_FAILED` | approved, signed |
| Unfunded payer | refused: `SPONSOR_POOL_BELOW_WATERMARK` | refused: `SPONSOR_GAS_PRICE_CAP_EXCEEDED` (errcode 165 before inclusion) |

Kit options (`minPoolWatermarkWei`, `maxAllowedGasLimit`) still work. `{ strict: true }` also refuses on WARN, e.g. a
SERIALIZED or clock-reading sponsor.

## For AI coding agents

[`skills/pharos-lanes/SKILL.md`](skills/pharos-lanes/SKILL.md) (also shipped in the npm package) tells an agent when to
run which command, what each exit code means, and the safety rules: never print keys, ask before `--broadcast`, only
check sponsors you own. Copy it next to the kit's `skills/pharos-sponsored-tx/` so an agent that writes a sponsor
audits it before it is funded.

## Use it as a gate

- **CI:** [`examples/github-actions/preflight-gate.yml`](examples/github-actions/preflight-gate.yml) fails a PR when a sponsored call would BLOCK or the sponsor serializes senders, and posts the report to the job summary. Add `pharos-lanes audit` the same way to gate a sponsor contract change.
- **Relayer / app:**

```js
import { LanesProvider, guardedSend, audit, watchOnce } from 'pharos-lanes';

const p = new LanesProvider('https://atlantic.dplabs-internal.com');   // retries transient RPC errors
const a = await audit(p, { sponsor, senders: [alice, bob], calls: [{ to, value: 0n, data }], gasLimit: 150000n, maxFeePerGas: 2n * 10n ** 9n });
if (a.verdict === 'FAIL') throw new Error('sponsor breaks policy: ' + a.checks.filter(c => c.status === 'fail').map(c => c.id));
const r = await guardedSend(p, { wallet, sponsor, target: to, data, broadcast: true });
// r.status: 'refused' | 'mined' | …   r.attribution.feeBearer: 'payer' | 'sender' | 'UNRESOLVED'   r.predictionMatched
```

Also exported: `quotaEdge`, `preflight`, `attribute`, `verifyClaims`, `traceWillPay`, `footprint`, `analyze`, `signSponsoredTx`, `encodeWillPay`, `REJECTIONS`.

## Why parallel safety matters

From the starter kit's sponsored-tx skill: *"Pharos executes transactions in parallel and detects conflicts per
contract address and storage slot. Every slot `willPay` touches joins that transaction's read/write set … every
transaction sponsored by that payer is then serialised"*, and *"`totalSponsored += 1; // one line removes all
parallelism`"*. Lanes measures that footprint, so you find the hot slot before your users do.

## Limits (honest notes)

- **Trace scope.** `audit` traces the paths your senders and inputs take. A rule broken only on an untested branch
  (another selector, an admin-set flag) is not seen. Pass more `--senders` / `--data` to cover more paths.
- **Trace fidelity** depends on the access list covering all state. If a sponsor used a Pharos-specific system
  contract or precompile, the trace could diverge. Lanes then says so and draws no conclusion (not seen on any sponsor so far).
- The clock replay assumes untouched future state reads as zero (true for fresh time buckets).
- Water level is estimated (~2e10 gas × cap, per organizer figures). Its errcode (164 reported by others, 159 in the kit) is not verified by us.
- Storage diffs of real txs can't see same-value rewrites. The trace can, and is used whenever it matches the node.
- `--history` replays at N-1 can fail for senders that weren't activated yet. Those txs are skipped.
- Checks reflect the latest block. Another tx landing first can change the outcome (preflight says so; `send` compares afterwards).
- The 2 × baseFee default assumes the base fee doesn't more than double before inclusion (it has been flat at 1 gwei on Atlantic).

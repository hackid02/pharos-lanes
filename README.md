# pharos-lanes

[![npm](https://img.shields.io/npm/v/pharos-lanes)](https://www.npmjs.com/package/pharos-lanes)
[![CI](https://github.com/hackid02/pharos-lanes/actions/workflows/ci.yml/badge.svg)](https://github.com/hackid02/pharos-lanes/actions/workflows/ci.yml)
[![Inspector](https://img.shields.io/badge/Inspector-live-555)](https://hackid02.github.io/pharos-lanes/)

Diagnostics for sponsored (`0x53`) transactions on Pharos Atlantic (chain 688689). Lanes checks a sponsor contract
against the starter kit's policy rules, tells you whether a sponsored call will be approved, revert or be declined
before you sign it, finds which storage slots force sponsored transactions to run one after another, and after a
transaction is mined, works out from state who paid the fee. It ships as a CLI, a library, a drop-in for the starter
kit's Track 2 guard, and a [browser Inspector](https://hackid02.github.io/pharos-lanes/).

Submission for Build Gasless on Pharos, Track 2 (preflight tool / SDK). On-chain proof: [SUBMISSION_PROOF.md](SUBMISSION_PROOF.md).

**72 tests** (46 JavaScript, 21 Foundry, 5 fork tests against live Atlantic) · **`npm run reproduce`: 16 of 16 steps**
re-derived from the live chain, no keys needed ([last run](evidence/reproduce.md)).

**▶ [Demo video (1:56, narrated, captioned)](https://github.com/hackid02/pharos-lanes/releases/download/demo-v1/lanes-demo.mp4)**: the problem, the four tools on live Atlantic data, the three
on-chain boundaries, and the starter-kit fix. ([release page](https://github.com/hackid02/pharos-lanes/releases/tag/demo-v1))

```bash
npx pharos-lanes preflight --sender 0x53F494772e05f3E967ca8d739f6395D76cD43B3A
```

[![Lanes Inspector showing a serialized sponsor: one written slot crosses every sender's lane](docs/inspector-serialized.png)](https://hackid02.github.io/pharos-lanes/)

<details><summary>Policy audit, quota edges and fee attribution in the Inspector</summary>

![Policy audit of FaucetSponsor: the determinism rule fails because willPay executes TIMESTAMP](docs/inspector-audit.png)

![Quota edges for B: gasLimit 300000 approved and 300001 declined; a reserve equal to the budget approved and 1 wei more declined](docs/inspector-edges.png)

![Who paid for the five boundary transactions: two declined with the sender paying, one sponsored, one sponsored and reverted, one direct](docs/inspector-who-paid.png)

</details>

## What it found on Atlantic

1. **The starter kit's Track 2 guard refuses every ChallengeSponsor call.** `SponsoredPreflightGuard` estimates gas
   without the sponsor's gas ceiling, the estimate trips ChallengeSponsor's 300,000 gas cap, and the guard returns
   `SPONSORED_ESTIMATE_FAILED` for valid and invalid calls alike. The Track 3 agent loop inherits it.
   `pharos-lanes/kit` replaces it with one import ([comparison](evidence/kit-guard-compare.md)).
2. **The public FaucetSponsor reads `block.timestamp` inside `willPay`**, which the kit's policy notes advise against.
   Replayed a day later, the same call writes a different value to the same slot ([audit](evidence/audit-faucet.md)).
3. **Signing at `eth_gasPrice` spends 5× the quota for the same fee.** Quota is reserved at
   `gasLimit × maxFeePerGas` and not refunded; the fee is `gasUsed × baseFee`. Two mined transactions, identical except
   for the fee cap, show it ([send-guarded.md](evidence/send-guarded.md)).

The full list, with evidence for each, is under [Findings](#findings).

## Try it

No clone and no keys. Every command below only reads the chain.

```bash
# Policy audit from an opcode trace of the deployed willPay (FaucetSponsor fails on determinism)
npx pharos-lanes audit --sponsor 0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356 \
  --senders 0x53F494772e05f3E967ca8d739f6395D76cD43B3A,0x03582AC4EFc6603D419700d297664E9a7B440d13

# Parallel safety: HotSlotSponsor writes one global slot, so senders serialize (exit 2)
npx pharos-lanes check --sponsor 0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA \
  --senders 0x53F494772e05f3E967ca8d739f6395D76cD43B3A,0x03582AC4EFc6603D419700d297664E9a7B440d13 --history 0

# Who paid: C's transaction was declined, the receipt names the sponsor, and C paid
npx pharos-lanes attribute 0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c

# Exact quota edges: gas cap and remaining budget, to the wei
npx pharos-lanes edge --sender 0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4
```

To re-derive every result in this repository from chain state (about 10 minutes, nothing is sent):

```bash
git clone https://github.com/hackid02/pharos-lanes && cd pharos-lanes && npm ci
npm run reproduce
```

The last run is in [evidence/reproduce.md](evidence/reproduce.md): 16 of 16 steps reproduced.

## For reviewers

| Criterion | Where | How to check |
|---|---|---|
| Boundary verification: 2 or more on-chain, categories A and B | Three boundaries and the wallet-B control, each predicted by `preflight` before sending; 5 of 5 predictions matched. [SUBMISSION_PROOF.md](SUBMISSION_PROOF.md), [boundary-verification.md](evidence/boundary-verification.md) | `npx pharos-lanes verify evidence/claims.json` (13 claims) |
| Category A, identity and call isolation | C, with no quota, is declined and pays its own gas. A's tampered gasLimit is declined and A pays. Every `audit` includes a sender-spoof probe | claims `B3-c-declined`, `B3b-a-tamper` |
| Category B, fee attribution and quota | An approved call that reverts still spends the full reserve, 44 times its gas cost. Only the sender's own quota slot changes | claims `B1+B2-a-revert`, `B-control`, `send-10gwei`, `send-2gwei` |
| Wallet-B control | One sponsored `run(1)`, paid by the sponsor; B's only transaction | claim `B-control` |
| Quota edges (read-only) | gasLimit 300,000 approved and 300,001 declined; a reserve equal to B's remaining budget approved and 1 wei more declined | [edge-b.md](evidence/edge-b.md), `npx pharos-lanes edge` |
| Snapshots and fee-attribution write-up | [snapshot-initial.json](evidence/snapshot-initial.json), [snapshot-final.json](evidence/snapshot-final.json), [attribution.md](evidence/attribution.md) | `npx pharos-lanes attribute <tx>` |
| Practical use | Eight commands on npm, a drop-in for the kit's guard, a CI gate, an agent skill, a library and a browser Inspector | [Try it](#try-it) |
| Reproducibility | `npm run reproduce` re-runs the tests, the 13 claims, 3 parallel-safety checks, 5 audits, 3 preflights, 2 edge probes and the pool monitor | [last run](evidence/reproduce.md), [CI](.github/workflows/ci.yml) |
| Tests | 21 Foundry tests (3 fuzz tests at 512 runs), 5 fork tests against live Atlantic, 46 JavaScript tests | `forge test`, `npm run test:fork`, `npm test` |
| Secrets | Keys are read from an env file to derive addresses, and to sign in `send`. None are in the repository; the Inspector takes addresses only | `git grep -i private_key` |

## Commands

| Command | Answers | Exit codes |
|---|---|---|
| `audit --sponsor <addr> --senders <a,b>` | Does the deployed `willPay` follow the kit's policy rules? | 0 pass, 3 warn, 4 fail |
| `preflight --sender <addr>` | Should this sponsored call be signed? | 0 go, 3 warn, 4 block |
| `check --senders <a,b,...>` | Do these senders share a written slot through this sponsor? | 0 safe or at risk, 2 serialized |
| `edge --sender <addr>` | Where exactly does the sponsor's answer change? | 0 edges match the rule, 7 otherwise |
| `send --sender A [--broadcast]` | Preflight, sign what was checked, send, and attribute the result | 0 sent and matched, 4 refused, 8 outcome differed |
| `attribute <tx>[,<tx>...]` | Who paid for a mined transaction? | 0, or 5 if any is unresolved |
| `watch --sponsor <addr>` | Will the sponsor pool keep sponsoring? | 0 ok, 3 warn, 4 alert |
| `verify [claims.json]` | Do the committed claims still hold on chain? | 0 all hold, 6 mismatch |

Every command accepts `--json` and `--md`. Senders can be addresses, or `A`, `B`, `C` read from an env file with
`PRIVATE_KEY_A/B/C` (`--env`). Keys only derive addresses, except in `send`, which signs locally. They are never sent
or printed. Defaults: ChallengeSponsor as the sponsor, ReferenceApp `run(1)` as the call, the public Atlantic RPC
(override with `--rpc` or `PHAROS_RPC_URL`).

### audit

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

`debug_traceCall` is not available on the public RPC, so Lanes traces locally. `eth_createAccessList` returns the
accounts and slots `willPay` touches; Lanes fetches that state at the same block, runs `willPay` in an ethereumjs EVM
with an opcode hook, and uses the trace only if its result equals the node's own `eth_call`. The hook sees every
SSTORE (including same-value rewrites, and writes a decline rolls back, which still join the write set), every clock
or block read and every external call. A DELEGATECALL into a proxy implementation runs in the sponsor's storage and
counts as the sponsor's own code. When `willPay` reads the clock, the call is replayed one day later to show what
changes.

| Rule from `SPONSOR_POLICY_NOTES` | ChallengeSponsor | FaucetSponsor | HotSlot | Sharded | RuleBreaker |
|---|---|---|---|---|---|
| Trust `msg.sender` | pass | pass | pass | pass | fail |
| Return the canonical `true` | pass | pass | pass | pass | pass |
| No clock or block reads | pass | fail (TIMESTAMP) | pass | pass | fail |
| No external calls | pass | pass (proxy) | pass | pass | fail |
| No slot shared across senders | pass | pass | fail (slot 0) | pass | fail (slots 0, 1) |
| Cap `ctx.gasLimit` | pass | pass | warn | pass | warn |
| Decline calls with value | pass | warn | warn | pass | warn |
| Verdict | PASS | FAIL | FAIL | PASS | FAIL |

Reports: [ChallengeSponsor](evidence/audit-challenge.md), [FaucetSponsor](evidence/audit-faucet.md),
[HotSlot](evidence/audit-hotslot.md), [Sharded](evidence/audit-sharded.md), [RuleBreaker](evidence/audit-rulebreaker.md).

### preflight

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
| 1 | Chain | the wrong RPC |
| 2 | Sender activated | a `0x53` transaction from an account that does not exist yet |
| 3 | Payer type | an EOA payer, which needs a payer signature, against a contract payer |
| 4 | Fee floor and quota per call | `maxFeePerGas` below the base fee, or above 4 × base fee (each call reserves several times what it costs) |
| 5 | Payer exit | `TX_SPONSOR_WITHDRAW_PENDING` |
| 6 | Gas-price cap | `TX_SPONSOR_GASPRICE_TOO_HIGH` (errcode 165 on Atlantic), or a payer with no cap registered |
| 7 | Water level | `TX_SPONSOR_BELOW_WATER_LEVEL`, estimated as `cap × 2e10` gas |
| 8 | Gas sizing | out-of-gas (which still spends quota) and an inflated gasLimit; recommends estimate × 1.2 |
| 9 | Sponsor decision | `willPay` called as the sender, with the sponsor's `checkPayment` reason when it has one |
| 10 | Quota headroom | budget against the reserve, and calls left |
| 11 | Target call | a revert with its decoded reason, and whether the sponsor would still charge for it |
| 12 | Node simulation | `eth_call` with `payer` and `payerData`, run by the node; any disagreement with checks 5 to 11 is flagged |
| 13 | Sponsor policy | this sender's `willPay` trace: clock reads or external calls make the preview unreliable |
| 14 | Parallel safety | written slots shared with peers, from the trace and from real transactions through the sponsor |

### edge

`willPay` is called as the sender, every call pinned to the same block. The gas cap is found by binary search; the
budget edge uses a gasLimit that divides the remaining budget exactly, so the reserve matches it to the wei.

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

### send

```bash
pharos-lanes send --sender A --env .env              # dry run: preflight and the signed transaction hash
pharos-lanes send --sender A --env .env --broadcast  # sends unless preflight blocks (--force to reproduce a boundary)
```

`send` signs the plan preflight checked (the mined hash equals the dry-run hash), waits for the receipt, attributes it
and compares the outcome with the prediction. Its `0x53` encoder is ported from the starter kit (Apache-2.0) and
produces byte-identical raw transactions on 300 random inputs.

### watch

```
✅ block 34412917 · sponsor 0xfa219F1493D5ee63cEbC266327E40F0A299D431B
   locked 409.995409875 PROS · water ~400.0 (cap 20.0 gwei) · headroom 9.995409875
   last 1000 blocks (14 min): spent 0.000068532 PROS, 2 tx(s) with sponsor events · runway ~33302.5 h
   0x53F4…3B3A quota 0.017858276 PROS (~119 call(s))
```

The burn rate compares `lockedBalanceOf` now with `--window` blocks ago, so the first run already has a rate. It
alerts on a paused registry, a missing cap, a pending exit, a balance below the water level, headroom under 1 %,
runway under 24 hours, and senders out of quota. `--interval 30 --json` streams NDJSON.

### check, attribute, verify

- `check` lists every slot each sender touches, marks it shared or per-sender, and proves written or read-only from
  the `willPay` trace and from real transactions (storage at N-1 and N). A shared written slot means SERIALIZED.
- `attribute` decides who paid from the sender's balance and nonce at N-1 and N, the fee and the quota. It does not
  use the receipt's `payer` field, which names the sponsor even when the sponsor declined. When neither explanation
  fits, it reports UNRESOLVED.
- `verify` re-checks [evidence/claims.json](evidence/claims.json) against the chain: receipt status, fee bearer,
  exact fee, balance and quota deltas, and named slots that must or must not change. CI runs it on every push.

## Drop-in for the starter kit's guard

`pharos-lanes/kit` has the same constructor, method and result shape as the kit's
`tracks/02-preflight-guard/SponsoredPreflightGuard`:

```diff
- import { SponsoredPreflightGuard } from '../02-preflight-guard/preflight_guard.mjs';
+ import { SponsoredPreflightGuard } from 'pharos-lanes/kit';
  const guard = new SponsoredPreflightGuard(rpc, config);
  const r = await guard.validateAndSign(wallet, { payer, to, data, value: 0n });
  // approved: r.signed.raw, r.gasPlan, r.lanes (the full preflight). Refused: r.reason, r.detail, r.remediation
```

Both guards on the same inputs, live and without broadcasting ([kit-guard-compare.md](evidence/kit-guard-compare.md),
`node scripts/kit-compare.mjs --kit <starter-kit>`):

| Call | Kit guard | `pharos-lanes/kit` |
|---|---|---|
| A, `run(1)` | refused, `SPONSORED_ESTIMATE_FAILED` | approved and signed, reserving a fifth of the kit's quota |
| A, `run(0)`, which reverts | refused, `SPONSORED_ESTIMATE_FAILED` | refused, `SPONSORED_SIMULATION_FAILED` with `ZeroInput()` decoded |
| C, no budget | refused, `SPONSORED_ESTIMATE_FAILED` | refused, `SPONSOR_DECLINED` (`InsufficientBudget`) |
| B, control | refused, `SPONSORED_ESTIMATE_FAILED` | approved and signed |
| Unfunded payer | refused, `SPONSOR_POOL_BELOW_WATERMARK` | refused, `SPONSOR_GAS_PRICE_CAP_EXCEEDED` (errcode 165) |

The kit's Track 3 agent loop runs unchanged with only that import replaced. The kit options `minPoolWatermarkWei` and
`maxAllowedGasLimit` still apply; `{ strict: true }` also refuses on warnings such as a serialized or clock-reading sponsor.

## Library, CI and agents

```js
import { LanesProvider, audit, guardedSend } from 'pharos-lanes';

const p = new LanesProvider('https://atlantic.dplabs-internal.com');   // retries transient RPC errors
const a = await audit(p, { sponsor, senders: [alice, bob], calls: [{ to, value: 0n, data }], gasLimit: 150000n, maxFeePerGas: 2n * 10n ** 9n });
if (a.verdict === 'FAIL') throw new Error('sponsor breaks policy: ' + a.checks.filter(c => c.status === 'fail').map(c => c.id));
const r = await guardedSend(p, { wallet, sponsor, target: to, data, broadcast: true });
// r.status: 'refused' | 'mined' | ...; r.attribution.feeBearer: 'payer' | 'sender' | 'UNRESOLVED'
```

Also exported: `preflight`, `quotaEdge`, `attribute`, `verifyClaims`, `traceWillPay`, `footprint`, `analyze`,
`signSponsoredTx`, `encodeWillPay`, `REJECTIONS`.

- CI: [examples/github-actions/preflight-gate.yml](examples/github-actions/preflight-gate.yml) fails a pull request
  when a sponsored call would be blocked or the sponsor serializes senders, and writes the report to the job summary.
- Agents: [skills/pharos-lanes/SKILL.md](skills/pharos-lanes/SKILL.md), shipped in the npm package, tells a coding
  agent which command to run when, what each exit code means, and its safety rules (never print keys, ask before
  `--broadcast`, only check sponsors you own). It is meant to sit next to the kit's `skills/pharos-sponsored-tx/`.

## Findings

| # | Finding | Evidence |
|---|---|---|
| 1 | A sponsor that increments a global counter in `willPay` serializes every sender. Lanes shows the shared write two ways: the opcode trace (SSTORE to slot 0 for each sender) and the storage diff of real transactions. The same policy with a per-sender mapping and an event is parallel-safe | [audit-hotslot.md](evidence/audit-hotslot.md), [audit-sharded.md](evidence/audit-sharded.md), claims `hotslot-*`, `sharded-*` |
| 2 | The public FaucetSponsor executes `TIMESTAMP` in `willPay` for its daily allowance. A day later the same call writes a different value to the same per-sender slot, so its accounting depends on which block includes the transaction. Its writes are per-sender, so it stays parallel-safe | [audit-faucet.md](evidence/audit-faucet.md) |
| 3 | The kit signs at `max(eth_gasPrice, baseFee)`, 10 gwei on Atlantic, while the fee charged is `gasUsed × 1 gwei`. Quota is reserved at `gasLimit × maxFeePerGas` and not refunded, so the same call spends 5× the quota at 10 gwei that it does at 2 gwei. Lanes defaults to 2 × base fee and warns above 4 × | [send-guarded.md](evidence/send-guarded.md), claims `send-10gwei`, `send-2gwei` |
| 4 | An approved call whose target reverts still spends the full reserve: A's `run(0)` used 0.000034 PROS of gas and 0.0015 PROS of quota | claim `B1+B2-a-revert` |
| 5 | A declined `0x53` receipt still reports `payer: <sponsor>` although the sender paid | [attribution.md](evidence/attribution.md) |
| 6 | The gas-price refusal is errcode 165 on Atlantic; the kit's table lists 160. Seen on a raw `0x53` send and on the node's sponsored `eth_call`. Other teams reported the same | [errcode-probe-gasprice.json](evidence/errcode-probe-gasprice.json) |
| 7 | ChallengeSponsor holds about 10 PROS above its estimated 400 PROS water level, 2.5 % headroom. At the burn measured during our sends that is about 33,000 hours of runway; raising its gas-price cap would put it below the line | `pharos-lanes watch`, [send-guarded.md](evidence/send-guarded.md) |
| 8 | The kit's Track 2 `SponsoredPreflightGuard` calls `sizeSponsoredGas()` without `estimateGasCeiling`, so every ChallengeSponsor call fails its estimate. The kit's own `lib/sponsored_step.mjs` passes the ceiling | [kit-guard-compare.md](evidence/kit-guard-compare.md) |

## Test fixtures

| | [HotSlotSponsor](contracts/HotSlotSponsor.sol) | [ShardedSponsor](contracts/ShardedSponsor.sol) |
|---|---|---|
| Metering | `totalSponsored += 1` (slot 0, shared) | `usedBySender[msg.sender] += 1` and `emit Sponsored(...)` |
| Slots written by A and C | slot 0, plus one each | one each, disjoint |
| `check` | SERIALIZED, exit 2 | PARALLEL-SAFE |
| `audit` | FAIL: shared write, no gas cap, no value check | PASS |
| On chain, `willPay` called directly by A and C | slot 0 changes in both transactions | only each sender's slot changes |
| Explorer, verified source | [0x0d53…90fA](https://atlantic.pharosscan.xyz/address/0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA) | [0x7776…92a3](https://atlantic.pharosscan.xyz/address/0x7776Ae8a16DF6cFA8B97Bc30909a88a0eE1d92a3) |

[RuleBreakerSponsor](contracts/RuleBreakerSponsor.sol) ([0x0D46…6cCD](https://atlantic.pharosscan.xyz/address/0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD))
breaks each policy rule so every `audit` check has a failing case, and [BudgetSponsor](contracts/BudgetSponsor.sol)
copies ChallengeSponsor's quota rule for the `edge` tests. None is funded as a payer; they are only called directly.
Deploy your own copies with `node scripts/deploy-fixtures.cjs .env`.

## Foundry against Atlantic

`forge test` runs the Solidity tests in [test/foundry](test/foundry). They read `willPay`'s write set with
`vm.record` and `vm.accesses`, the same set of slots that joins a sponsored transaction's write set on Pharos.

Foundry pins forked state with EIP-1898 `{"blockHash": ...}` parameters, which the Atlantic RPC rejects
(`PARAM_VERIFY_ERROR: failed to parse block hash or number`). [scripts/fork-proxy.mjs](scripts/fork-proxy.mjs) is a
local proxy with no dependencies that rewrites them to block numbers, so `forge test --fork-url` and
`anvil --fork-url` work against Atlantic:

```bash
node scripts/fork-proxy.mjs 8546 &
forge test --match-contract Fork --fork-url http://127.0.0.1:8546 --fork-block-number $(cast block-number --rpc-url https://atlantic.dplabs-internal.com)
npm run test:fork    # the same, in one command
```

## Why parallel safety matters

From the starter kit's sponsored-transaction skill: *"Pharos executes transactions in parallel and detects conflicts
per contract address and storage slot. Every slot `willPay` touches joins that transaction's read/write set … every
transaction sponsored by that payer is then serialised"*, with the example *"`totalSponsored += 1; // one line removes
all parallelism`"*.

## Limitations

- `audit` covers the paths taken by the senders and calldata you pass. A rule broken only on another branch (another
  selector, an admin flag) is not seen; pass more `--senders` or `--data` to cover it.
- The local trace depends on the access list covering all state. A sponsor that used a Pharos-specific system contract
  or precompile could diverge; Lanes then reports the divergence and draws no conclusion. No sponsor tested so far has.
- The one-day clock replay assumes storage not yet written reads as zero, which holds for fresh time buckets.
- The water level is an estimate (about 2e10 gas × cap, from organizer figures). Its errcode (164 reported by others,
  159 in the kit) is not verified here.
- Storage diffs of real transactions miss same-value rewrites. The trace sees them and is used whenever it matches the node.
- `--history` replays at N-1 fail for senders that were not yet activated; those transactions are skipped.
- Every check reflects the latest block. A transaction landing first can change the outcome; `send` compares afterwards.
- The 2 × base fee default assumes the base fee does not more than double before inclusion. It has stayed at 1 gwei on Atlantic.

## License

MIT. The `0x53` encoder in `src/tx53.ts` is ported from the Pharos starter kit (Apache-2.0).

# pharos-lanes

[![npm](https://img.shields.io/npm/v/pharos-lanes)](https://www.npmjs.com/package/pharos-lanes)

Parallel-safety diagnostics for sponsored transactions on Pharos Atlantic testnet (chain 688689).

Pharos runs transactions in parallel and detects conflicts by contract + storage slot. Every slot a
sponsor's `willPay` writes joins the transaction's write set — so one careless sponsor policy (say, a
global "total sponsored" counter) silently forces **all** its users into a single lane.

**Lanes** tells you, before you send anything, which slots a sponsored tx touches for each sender,
which of them are shared, which are actually written, and whether your senders' txs can run in parallel.

> Build Gasless on Pharos — Track 2 (preflight tool).

## Quick start

```bash
npx pharos-lanes check --senders 0xAddr1,0xAddr2
```

Or from source:

```bash
git clone https://github.com/hackid02/pharos-lanes && cd pharos-lanes
npm install && npm run build
node dist/cli.js check --senders 0xAddr1,0xAddr2
```

With an env file holding `PRIVATE_KEY_A/B/C` (keys are only used to derive addresses, never sent or printed):

```bash
node dist/cli.js check --senders A,B,C --env .env
```

Example output (ChallengeSponsor, Dec 10 2026):

```
Slots
  0xfa21…431b 0x…1             sponsor  shared      read-only   all/many
  0xfa21…431b 0x9bb928…67b0    sponsor  per-sender  written     A
  0xfa21…431b 0x714927…b2f0    sponsor  per-sender  written     B
  0xfa21…431b 0x40ae79…71f7    sponsor  per-sender  written     C

Verdict: ✅ PARALLEL-SAFE — senders touch no shared written slot; their txs can run in separate lanes.
```

Exit code: `0` safe / at-risk, `2` serialized, `1` error — drop it into CI to block a sponsor policy that
would serialize your users. `--json` prints the full machine-readable report, `--md` a Markdown report.

## Live results (Atlantic, Dec 10 2026)

| Sponsor | Shared slots | Verdict | Report |
|---|---|---|---|
| ChallengeSponsor `0xfa21…431B` | 1, read-only | ✅ parallel-safe | [evidence/lanes-challenge-sponsor.md](evidence/lanes-challenge-sponsor.md) |
| FaucetSponsor `0x0873…1356` (proxy) | 2, read-only (incl. EIP-1967 impl slot) | ✅ parallel-safe | [evidence/lanes-faucet-sponsor.md](evidence/lanes-faucet-sponsor.md) |
| HotSlotSponsor `0x0d53…90fA` (our fixture) | 1, **written** (global counter) | ⛔ serialized | [evidence/lanes-hotslot-sponsor.md](evidence/lanes-hotslot-sponsor.md) |

[`contracts/HotSlotSponsor.sol`](contracts/HotSlotSponsor.sol) is a deliberately bad policy: it checks
`ctx.sender == msg.sender` correctly, but bumps a global `totalSponsored` counter on every approval.
It was deployed and exercised with two direct `willPay` calls (see
[deployments/hotslot-688689.json](deployments/hotslot-688689.json)); Lanes proves the shared write from
the storage diff and flags every sender pair. Reproduce: `node scripts/deploy-hotslot.cjs .env`.

## Library

```js
import { footprint, writeEvidence, analyze } from 'pharos-lanes';
```

## How it works

Everything is read-only (`eth_call`, `eth_createAccessList`, `eth_getStorageAt`, `eth_getLogs`).

1. **Footprint.** For each sender, Lanes calls `willPay(ctx)` directly *as that sender* (the same
   `msg.sender` the node uses in the sponsor frame) through `eth_createAccessList`. This returns the
   sponsor's touched slots even when the sponsor **declines** the sender. The target call gets its own
   access list.
2. **Write evidence.** Access lists don't separate reads from writes, and `debug_traceCall` /
   `eth_simulateV1` are blocked on the public RPC. So Lanes finds recent real sponsored txs (sponsor
   event logs, or `--tx`), replays their footprint at block N-1, and diffs every touched slot between
   N-1 and N. A changed value is proof of a write.
3. **Verdict.** Slots touched by more than one sender are *shared*. Two senders conflict if they share
   a slot that is written (`serialized`) or not proven read-only (`at-risk`).

## Options

Run `node dist/cli.js --help`. Defaults target the event's ChallengeSponsor + ReferenceApp `run(1)`.

## Limits

- A slot rewritten with the same value looks unchanged in a storage diff.
- Per-sender slots marked `inferred-written` are written for *other* senders on-chain, not yet for this one.
- Replaying at N-1 can fail for senders that weren't activated yet; those txs are skipped with a reason.
- Footprints reflect the latest state; branches that depend on changing state may touch other slots.

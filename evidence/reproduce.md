### Lanes reproduce

Run 2026-12-11T12:12:30.268Z · `npm run reproduce` · 14/14 reproduced

| | Step | Claim | Result | Time |
|---|---|---|---|---|
| ✅ | npm test | unit + contract tests (in-memory EVM, no chain) | 36 passed, 0 failed | 5.6s |
| ✅ | verify | every committed on-chain claim re-derives from chain state | 13/13 claims hold | 34.9s |
| ✅ | check ChallengeSponsor | PARALLEL-SAFE (per-sender slot written, shared slot read-only) | Verdict: ✅ PARALLEL-SAFE | 52.6s |
| ✅ | check HotSlotSponsor | SERIALIZED (slot 0 written by every sender) | Verdict: ⛔ SERIALIZED | 18.0s |
| ✅ | check ShardedSponsor | PARALLEL-SAFE (the fix) | Verdict: ✅ PARALLEL-SAFE | 20.2s |
| ✅ | audit ChallengeSponsor | PASS: follows every SPONSOR_POLICY_NOTES rule | Verdict: ✅ PASS | 33.9s |
| ✅ | audit ShardedSponsor | PASS | Verdict: ✅ PASS | 22.5s |
| ✅ | audit HotSlotSponsor | FAIL: write-set (slot 0 shared) | Verdict: ⛔ FAIL | 27.9s |
| ✅ | audit RuleBreakerSponsor | FAIL: identity + clock + external call + hot slots | Verdict: ⛔ FAIL | 34.5s |
| ✅ | audit FaucetSponsor | FAIL: deterministic (reads TIMESTAMP for its daily allowance) | Verdict: ⛔ FAIL | 38.7s |
| ✅ | preflight A | GO or WARN: A can be sponsored now | Verdict: ✅ GO | 50.2s |
| ✅ | preflight C | BLOCK: zero quota, sponsor declines, C would pay | Verdict: ⛔ BLOCK | 52.2s |
| ✅ | preflight A @ 10 gwei | WARN fee-reserve: eth_gasPrice burns ~10× the quota it costs | Verdict: ⚠️  WARN | 53.4s |
| ✅ | watch ChallengeSponsor | registry health readable (locked, water level, runway) | exit 0 | 6.4s |

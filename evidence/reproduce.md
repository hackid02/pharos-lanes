### Lanes reproduce

Run 2026-12-11T16:32:52.448Z · `npm run reproduce` · 16/16 reproduced

| | Step | Claim | Result | Time |
|---|---|---|---|---|
| ✅ | npm test | unit + contract tests (in-memory EVM, no chain) | 46 passed, 0 failed | 8.9s |
| ✅ | verify | every committed on-chain claim re-derives from chain state | 13/13 claims hold | 56.6s |
| ✅ | check ChallengeSponsor | PARALLEL-SAFE (per-sender slot written, shared slot read-only) | Verdict: ✅ PARALLEL-SAFE | 132.8s |
| ✅ | check HotSlotSponsor | SERIALIZED (slot 0 written by every sender) | Verdict: ⛔ SERIALIZED | 25.1s |
| ✅ | check ShardedSponsor | PARALLEL-SAFE (the fix) | Verdict: ✅ PARALLEL-SAFE | 31.5s |
| ✅ | audit ChallengeSponsor | PASS: follows every SPONSOR_POLICY_NOTES rule | Verdict: ✅ PASS | 80.2s |
| ✅ | audit ShardedSponsor | PASS | Verdict: ✅ PASS | 48.0s |
| ✅ | audit HotSlotSponsor | FAIL: write-set (slot 0 shared) | Verdict: ⛔ FAIL | 39.5s |
| ✅ | audit RuleBreakerSponsor | FAIL: identity + clock + external call + hot slots | Verdict: ⛔ FAIL | 50.9s |
| ✅ | audit FaucetSponsor | FAIL: deterministic (reads TIMESTAMP for its daily allowance) | Verdict: ⛔ FAIL | 48.8s |
| ✅ | preflight A | GO or WARN: A can be sponsored now | Verdict: ✅ GO | 31.0s |
| ✅ | preflight C | BLOCK: zero quota, sponsor declines, C would pay | Verdict: ⛔ BLOCK | 25.1s |
| ✅ | preflight A @ 10 gwei | WARN fee-reserve: eth_gasPrice burns ~10× the quota it costs | Verdict: ⚠️  WARN | 24.5s |
| ✅ | edge A | exact edges: gasLimit 300000 approved / 300001 declined; reserve == budget approved, more declined | exit 0 | 68.7s |
| ✅ | edge C | no edge: C has zero budget, willPay declines everything | exit 0 | 10.2s |
| ✅ | watch ChallengeSponsor | registry health readable (locked, water level, runway) | exit 0 | 9.0s |

### Lanes audit: sponsor `0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA`

Block 34412237 · Pharos Atlantic (688689) · **Verdict: FAIL**

Rules from the starter kit's `docs/SPONSOR_POLICY_NOTES.md`, checked against an opcode trace of the deployed `willPay` (local EVM, state from the node's access list, result cross-checked with the node's `eth_call`).

| Sender | willPay | SSTORE | SLOAD | Opcodes | Matches node |
|---|---|---|---|---|---|
| `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | approved | 2 | 2 | 187 | yes |
| `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` | approved | 2 | 2 | 187 | yes |
| `0x03582AC4EFc6603D419700d297664E9a7B440d13` | approved | 2 | 2 | 187 | yes |

| | Rule | Result | Fix |
|---|---|---|---|
| ✅ | Local trace must reproduce the node’s eth_call exactly | 3/3 local traces return exactly what the node returns (0x53F4…3B3A approved, 187 steps; 0x2B5f…3eC4 approved, 187 steps; 0x0358…0d13 approved, 187 steps) |  |
| ✅ | Trust msg.sender: decline when ctx.sender != msg.sender | spoof probe: 0x53F4…3B3A describing 0x2B5f…3eC4 → declined (false) |  |
| ✅ | Return canonical true (exactly 32 bytes ending in 0x01) | approval returns exactly 0x…01 (3 traces) |  |
| ✅ | Stay deterministic: no block.timestamp, block.number or blockhash | no TIMESTAMP / NUMBER / BLOCKHASH / PREVRANDAO / COINBASE executed (561 opcodes traced) |  |
| ✅ | Don’t make external calls from willPay | no calls to other contracts |  |
| ⛔ | Don’t serialise your payer: no slot written by every sponsored tx | slot 0 written by the willPay of 3 different senders — PROVEN by execution: every sponsored tx through this payer runs one after another | Per-sender mapping, events for metering, or buckets[uint160(msg.sender) % N]. |
| ℹ️ | Make willPay view if the policy doesn’t need to record anything | willPay records state (6 SSTORE(s) traced) — fine when it is per-sender quota |  |
| ⚠️ | Cap ctx.gasLimit: quota is reserved at gasLimit × maxFeePerGas | gasLimit 30,000,000 is APPROVED — an inflated gasLimit reserves and burns quota (refunds don't restore it) | Decline when ctx.gasLimit exceeds what your target needs (+20%). |
| ⚠️ | Baseline protection: decline value-bearing calls | a call carrying value 1 wei is APPROVED | Decline when ctx.calls[i].value != 0 unless you mean to sponsor transfers. |
| ℹ️ | Events for metering: events don’t join the write set | willPay emits no events |  |

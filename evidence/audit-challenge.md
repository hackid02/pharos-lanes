### Lanes audit: sponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`

Block 34412136 · Pharos Atlantic (688689) · **Verdict: PASS**

Rules from the starter kit's `docs/SPONSOR_POLICY_NOTES.md`, checked against an opcode trace of the deployed `willPay` (local EVM, state from the node's access list, result cross-checked with the node's `eth_call`).

| Sender | willPay | SSTORE | SLOAD | Opcodes | Matches node |
|---|---|---|---|---|---|
| `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | approved | 1 | 2 | 1078 | yes |
| `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` | approved | 1 | 2 | 1078 | yes |
| `0x03582AC4EFc6603D419700d297664E9a7B440d13` | declined | 0 | 2 | 950 | yes |

| | Rule | Result | Fix |
|---|---|---|---|
| ✅ | Local trace must reproduce the node’s eth_call exactly | 3/3 local traces return exactly what the node returns (0x53F4…3B3A approved, 1078 steps; 0x2B5f…3eC4 approved, 1078 steps; 0x0358…0d13 declined, 950 steps) |  |
| ✅ | Trust msg.sender: decline when ctx.sender != msg.sender | spoof probe: 0x53F4…3B3A describing 0x2B5f…3eC4 → declined (false) |  |
| ✅ | Return canonical true (exactly 32 bytes ending in 0x01) | approval returns exactly 0x…01 (2 traces) |  |
| ✅ | Stay deterministic: no block.timestamp, block.number or blockhash | no TIMESTAMP / NUMBER / BLOCKHASH / PREVRANDAO / COINBASE executed (3106 opcodes traced) |  |
| ✅ | Don’t make external calls from willPay | no calls to other contracts |  |
| ✅ | Don’t serialise your payer: no slot written by every sponsored tx | every written slot is per-sender (2 slot(s) across 2 sender(s), none shared) |  |
| ℹ️ | Make willPay view if the policy doesn’t need to record anything | willPay records state (2 SSTORE(s) traced) — fine when it is per-sender quota |  |
| ✅ | Cap ctx.gasLimit: quota is reserved at gasLimit × maxFeePerGas | gasLimit 30,000,000 → declined |  |
| ✅ | Baseline protection: decline value-bearing calls | a call carrying value 1 wei → declined |  |
| ℹ️ | Events for metering: events don’t join the write set | willPay emits 2 event(s) across 3 trace(s) |  |

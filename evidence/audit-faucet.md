### Lanes audit: sponsor `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356`

Block 34412188 · Pharos Atlantic (688689) · **Verdict: FAIL**

Rules from the starter kit's `docs/SPONSOR_POLICY_NOTES.md`, checked against an opcode trace of the deployed `willPay` (local EVM, state from the node's access list, result cross-checked with the node's `eth_call`).

| Sender | willPay | SSTORE | SLOAD | Opcodes | Matches node |
|---|---|---|---|---|---|
| `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | approved | 2 | 3 | 1621 | yes |
| `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` | approved | 2 | 3 | 1621 | yes |
| `0x03582AC4EFc6603D419700d297664E9a7B440d13` | approved | 2 | 3 | 1621 | yes |

| | Rule | Result | Fix |
|---|---|---|---|
| ✅ | Local trace must reproduce the node’s eth_call exactly | 3/3 local traces return exactly what the node returns (0x53F4…3B3A approved, 1621 steps; 0x2B5f…3eC4 approved, 1621 steps; 0x0358…0d13 approved, 1621 steps) |  |
| ✅ | Trust msg.sender: decline when ctx.sender != msg.sender | spoof probe: 0x53F4…3B3A describing 0x2B5f…3eC4 → declined (false) |  |
| ✅ | Return canonical true (exactly 32 bytes ending in 0x01) | approval returns exactly 0x…01 (3 traces) |  |
| ⛔ | Stay deterministic: no block.timestamp, block.number or blockhash | willPay executes TIMESTAMP (pc 5717): nodes can reach different decisions, users get unexpected failed receipts. Replayed 1 day later: same decision, but willPay writes DIFFERENT VALUES to 0x9bb928…67b0 (a time window resets the counter): quota accounting depends on which block includes the tx. | Move time windows off-chain (payerData signed by your service) or drop them. |
| ✅ | Don’t make external calls from willPay | no calls to other contracts (proxy: DELEGATECALL to implementation 0x2685…f585 runs in the sponsor's own storage) |  |
| ✅ | Don’t serialise your payer: no slot written by every sponsored tx | every written slot is per-sender (3 slot(s) across 3 sender(s), none shared) |  |
| ℹ️ | Make willPay view if the policy doesn’t need to record anything | willPay records state (6 SSTORE(s) traced) — fine when it is per-sender quota |  |
| ✅ | Cap ctx.gasLimit: quota is reserved at gasLimit × maxFeePerGas | gasLimit 30,000,000 → declined |  |
| ⚠️ | Baseline protection: decline value-bearing calls | a call carrying value 1 wei is APPROVED | Decline when ctx.calls[i].value != 0 unless you mean to sponsor transfers. |
| ℹ️ | Events for metering: events don’t join the write set | willPay emits 3 event(s) across 3 trace(s) |  |

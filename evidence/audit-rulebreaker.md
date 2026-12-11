### Lanes audit: sponsor `0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD`

Block 34412322 · Pharos Atlantic (688689) · **Verdict: FAIL**

Rules from the starter kit's `docs/SPONSOR_POLICY_NOTES.md`, checked against an opcode trace of the deployed `willPay` (local EVM, state from the node's access list, result cross-checked with the node's `eth_call`).

| Sender | willPay | SSTORE | SLOAD | Opcodes | Matches node |
|---|---|---|---|---|---|
| `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | approved | 2 | 3 | 668 | yes |
| `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` | approved | 2 | 3 | 668 | yes |
| `0x03582AC4EFc6603D419700d297664E9a7B440d13` | approved | 2 | 3 | 668 | yes |

| | Rule | Result | Fix |
|---|---|---|---|
| ✅ | Local trace must reproduce the node’s eth_call exactly | 3/3 local traces return exactly what the node returns (0x53F4…3B3A approved, 668 steps; 0x2B5f…3eC4 approved, 668 steps; 0x0358…0d13 approved, 668 steps) |  |
| ⛔ | Trust msg.sender: decline when ctx.sender != msg.sender | willPay called by 0x53F4…3B3A describing 0x2B5f…3eC4 as ctx.sender → APPROVED. Anyone can describe someone else's tx. | Add `if (ctx.sender != msg.sender) return false;` first. |
| ✅ | Return canonical true (exactly 32 bytes ending in 0x01) | approval returns exactly 0x…01 (3 traces) |  |
| ⛔ | Stay deterministic: no block.timestamp, block.number or blockhash | willPay executes TIMESTAMP (pc 297), NUMBER (pc 473): nodes can reach different decisions, users get unexpected failed receipts. Replayed 1 day later: same decision, but willPay writes DIFFERENT VALUES to slot 1 (a time window resets the counter): quota accounting depends on which block includes the tx. | Move time windows off-chain (payerData signed by your service) or drop them. |
| ⛔ | Don’t make external calls from willPay | willPay makes STATICCALL 0x6971…f6c5: the decision depends on another contract's state | Cache what you need in the sponsor’s own storage (admin-updated), or pass it in payerData. |
| ⛔ | Don’t serialise your payer: no slot written by every sponsored tx | slot 0, slot 1 written by the willPay of 3 different senders — PROVEN by execution: every sponsored tx through this payer runs one after another | Per-sender mapping, events for metering, or buckets[uint160(msg.sender) % N]. |
| ℹ️ | Make willPay view if the policy doesn’t need to record anything | willPay records state (6 SSTORE(s) traced) — fine when it is per-sender quota |  |
| ⚠️ | Cap ctx.gasLimit: quota is reserved at gasLimit × maxFeePerGas | gasLimit 30,000,000 is APPROVED — an inflated gasLimit reserves and burns quota (refunds don't restore it) | Decline when ctx.gasLimit exceeds what your target needs (+20%). |
| ⚠️ | Baseline protection: decline value-bearing calls | a call carrying value 1 wei is APPROVED | Decline when ctx.calls[i].value != 0 unless you mean to sponsor transfers. |
| ℹ️ | Events for metering: events don’t join the write set | willPay emits no events |  |

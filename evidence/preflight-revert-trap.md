### Lanes preflight: A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` → sponsor `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356`

Block 34331011 · Pharos Atlantic (688689) · **Verdict: BLOCK**

| | Check | Result | Fix |
|---|---|---|---|
| ✅ | Chain | Pharos Atlantic (688689) |  |
| ✅ | Sender activated | nonce 2, balance 0.01991126 PROS |  |
| ℹ️ | Payer type | contract payer — willPay(ctx) decides |  |
| ✅ | Fee floor | maxFeePerGas 10.0 gwei ≥ baseFee 1.0 gwei |  |
| ✅ | Payer exit | no exit pending |  |
| ✅ | Gas-price cap | 10.0 gwei ≤ payer cap 20.0 gwei |  |
| ✅ | Water level | locked 999.96934435 PROS ≥ ~400.0 PROS needed at a 20.0 gwei cap |  |
| ⚠️ | Gas sizing | could not estimate gas; using 150000 |  |
| ✅ | Sponsor decision | willPay → true |  |
| ⛔ | Target call | reverts: ZeroInput() 0xaf458c07 — the sponsor WOULD approve, so this burns 0.0015 PROS of quota and the payer pays gasUsed for nothing | Fix the call inputs; never send a sponsored tx whose target reverts. |
| ℹ️ | Parallel safety | no peers or real txs to compare against — pass --peers or --history |  |

**Plan:** gasLimit `150000`, maxFeePerGas `10.0 gwei` → quota reserve `0.0015 PROS`

### Lanes preflight: A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` → sponsor `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356`

Block 34331046 · Pharos Atlantic (688689) · **Verdict: WARN**

| | Check | Result | Fix |
|---|---|---|---|
| ✅ | Chain | Pharos Atlantic (688689) |  |
| ✅ | Sender activated | nonce 2, balance 0.01991126 PROS |  |
| ℹ️ | Payer type | contract payer — willPay(ctx) decides |  |
| ✅ | Fee floor | maxFeePerGas 10.0 gwei ≥ baseFee 1.0 gwei |  |
| ✅ | Payer exit | no exit pending |  |
| ✅ | Gas-price cap | 10.0 gwei ≤ payer cap 20.0 gwei |  |
| ✅ | Water level | locked 999.96934435 PROS ≥ ~400.0 PROS needed at a 20.0 gwei cap |  |
| ⚠️ | Gas sizing | gasLimit 300000 is 3.28× the recommended 91431 — over-reserves 0.00208569 PROS of quota per tx (refunds don't restore quota) | Use gasLimit 91431 (estimate 76192 + 20%). |
| ✅ | Sponsor decision | willPay → true |  |
| ✅ | Target call | eth_call succeeds |  |
| ℹ️ | Parallel safety | no peers or real txs to compare against — pass --peers or --history |  |

**Plan:** gasLimit `300000` (recommended `91431`, estimate `76192`), maxFeePerGas `10.0 gwei` → quota reserve `0.003 PROS`

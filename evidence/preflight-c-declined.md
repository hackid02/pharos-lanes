### Lanes preflight: C `0x03582AC4EFc6603D419700d297664E9a7B440d13` → sponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`

Block 34331029 · Pharos Atlantic (688689) · **Verdict: BLOCK**

| | Check | Result | Fix |
|---|---|---|---|
| ✅ | Chain | Pharos Atlantic (688689) |  |
| ✅ | Sender activated | nonce 3, balance 0.019787973 PROS |  |
| ℹ️ | Payer type | contract payer — willPay(ctx) decides |  |
| ✅ | Fee floor | maxFeePerGas 10.0 gwei ≥ baseFee 1.0 gwei |  |
| ✅ | Payer exit | no exit pending |  |
| ✅ | Gas-price cap | 10.0 gwei ≤ payer cap 20.0 gwei |  |
| ✅ | Water level | locked 409.997328341 PROS ≥ ~400.0 PROS needed at a 20.0 gwei cap |  |
| ✅ | Gas sizing | gasLimit 34827 (estimate 29022, plain (sponsored estimate failed — sponsor overhead not included)); reserves 0.00034827 PROS |  |
| ⛔ | Sponsor decision | willPay → false — checkPayment: InsufficientBudget, remaining 0.0 PROS. A declined 0x53 tx is still included and the SENDER pays its gas. | Do not send; get a budget / meet the sponsor policy first. |
| ⛔ | Quota headroom | budget 0.0 PROS < reserve 0.00034827 PROS | Lower gasLimit/maxFeePerGas, or request a top-up. |
| ✅ | Target call | eth_call succeeds |  |
| ℹ️ | Parallel safety | no peers or real txs to compare against — pass --peers or --history |  |

**Plan:** gasLimit `34827` (recommended `34827`, estimate `29022`), maxFeePerGas `10.0 gwei` → quota reserve `0.00034827 PROS`

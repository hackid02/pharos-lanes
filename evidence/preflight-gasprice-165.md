### Lanes preflight: A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` → sponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`

Block 34342564 · Pharos Atlantic (688689) · **Verdict: BLOCK**

| | Check | Result | Fix |
|---|---|---|---|
| ✅ | Chain | Pharos Atlantic (688689) |  |
| ✅ | Sender activated | nonce 5, balance 0.019852992 PROS |  |
| ℹ️ | Payer type | contract payer — willPay(ctx) decides |  |
| ✅ | Fee floor | maxFeePerGas 25.0 gwei ≥ baseFee 1.0 gwei |  |
| ✅ | Payer exit | no exit pending |  |
| ⛔ | Gas-price cap | 25.0 gwei > payer cap 20.0 gwei — the RPC rejects it before inclusion: TX_SPONSOR_GASPRICE_TOO_HIGH (errcode 165, verified on Atlantic) | Sign with maxFeePerGas ≤ 20.0 gwei. |
| ✅ | Water level | locked 409.997157045 PROS ≥ ~400.0 PROS needed at a 20.0 gwei cap |  |
| ✅ | Gas sizing | gasLimit 34827 (estimate 29022, plain (sponsored estimate failed — sponsor overhead not included)); reserves 0.000870675 PROS |  |
| ✅ | Sponsor decision | willPay → true — checkPayment: Approved, remaining 0.0185 PROS |  |
| ✅ | Quota headroom | budget 0.0185 PROS covers 21 more call(s) at 0.000870675 PROS each |  |
| ✅ | Target call | eth_call succeeds |  |
| ⛔ | Node simulation | the node refuses it: errcode: 165, errmsg: TX_SPONSOR_GASPRICE_TOO_HIGH | Fix the rejection above before signing. |
| ℹ️ | Parallel safety | no peers or real txs to compare against — pass --peers or --history |  |

**Plan:** gasLimit `34827` (recommended `34827`, estimate `29022`), maxFeePerGas `25.0 gwei` → quota reserve `0.000870675 PROS`

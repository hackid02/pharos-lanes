### Lanes preflight: B `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` → sponsor `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356`

Block 34331060 · Pharos Atlantic (688689) · **Verdict: GO**

| | Check | Result | Fix |
|---|---|---|---|
| ✅ | Chain | Pharos Atlantic (688689) |  |
| ✅ | Sender activated | nonce 1, balance 0.019979 PROS |  |
| ℹ️ | Payer type | contract payer — willPay(ctx) decides |  |
| ✅ | Fee floor | maxFeePerGas 10.0 gwei ≥ baseFee 1.0 gwei |  |
| ✅ | Payer exit | no exit pending |  |
| ✅ | Gas-price cap | 10.0 gwei ≤ payer cap 20.0 gwei |  |
| ✅ | Water level | locked 999.96934435 PROS ≥ ~400.0 PROS needed at a 20.0 gwei cap |  |
| ✅ | Gas sizing | gasLimit 91431 (estimate 76192, sponsored); reserves 0.00091431 PROS |  |
| ✅ | Sponsor decision | willPay → true |  |
| ✅ | Target call | eth_call succeeds |  |
| ✅ | Parallel safety | PARALLEL-SAFE against 4 peer(s) (2 tx(s) of write evidence) |  |

**Plan:** gasLimit `91431` (recommended `91431`, estimate `76192`), maxFeePerGas `10.0 gwei` → quota reserve `0.00091431 PROS`

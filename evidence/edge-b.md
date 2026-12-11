### Lanes quota edges: B `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4`

Sponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B` · block 34427763 · Pharos Atlantic (688689). Every row is a free `eth_call` of `willPay` as the sender, pinned to the same block; nothing was sent.

Remaining budget: `9465230000000000` wei (0.00946523 PROS)

| Edge | gasLimit | maxFeePerGas | reserve (wei) | willPay | checkPayment |
|---|---|---|---|---|---|
| gas cap | 300000 | 0.000000001 gwei | `300000` | **true** | Approved |
| gas cap + 1 | 300001 | 0.000000001 gwei | `300001` | false | GasLimitTooHigh |
| reserve = budget | 296875 | 31.88288 gwei | `9465230000000000` | **true** | Approved |
| reserve = budget + 1 wei | 194899 | 48.564795099 gwei | `9465230000000001` | false | InsufficientBudget |

At the recommended plan (gasLimit 53477, 2.0 gwei) the budget covers **88** more sponsored call(s).

✅ **Rule:** approve iff gasLimit ≤ 300000 and gasLimit × maxFeePerGas ≤ remaining budget (equality approved, +1 wei declined)

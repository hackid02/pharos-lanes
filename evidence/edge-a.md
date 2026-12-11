### Lanes quota edges: A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A`

Sponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B` · block 34427675 · Pharos Atlantic (688689). Every row is a free `eth_call` of `willPay` as the sender, pinned to the same block; nothing was sent.

Remaining budget: `17858276000000000` wei (0.017858276 PROS)

| Edge | gasLimit | maxFeePerGas | reserve (wei) | willPay | checkPayment |
|---|---|---|---|---|---|
| gas cap | 300000 | 0.000000001 gwei | `300000` | **true** | Approved |
| gas cap + 1 | 300001 | 0.000000001 gwei | `300001` | false | GasLimitTooHigh |
| reserve = budget | 256000 | 69.758890625 gwei | `17858276000000000` | **true** | Approved |
| next fee step | 256000 | 69.758890626 gwei | `17858276000256000` | false | InsufficientBudget |

At the recommended plan (gasLimit 53477, 2.0 gwei) the budget covers **166** more sponsored call(s).

> reserve == budget is exact; no gasLimit in range factors budget + 1 (17858276000000001), so the declined row is the next fee step.

✅ **Rule:** approve iff gasLimit ≤ 300000 and gasLimit × maxFeePerGas ≤ remaining budget (equality approved)

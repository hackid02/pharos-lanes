# Boundary verification — Lanes prediction vs. on-chain receipt

Predictions: [boundary-predictions.json](boundary-predictions.json) (generated 2026-12-10T17:32:13.996Z, before any tx was sent).

| Kata | Step | Lanes predicted | On-chain | Match | Fee bearer | Sponsor slots written (N-1 → N) | Tx |
|---|---|---|---|---|---|---|---|
| 01 | c-spoof-payerdata | declined (BLOCK) | declined (status 0) | ✅ | Sender (0x03582AC4EFc6603D419700d297664E9a7B440d13) | none | [0xb82510ae…](https://atlantic.pharosscan.xyz/tx/0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c) |
| 01 | a-tamper | declined (BLOCK) | declined (status 0) | ✅ | Sender (0x53F494772e05f3E967ca8d739f6395D76cD43B3A) | none | [0x72858538…](https://atlantic.pharosscan.xyz/tx/0x7285853890d6a5fe00f6686747d679bfe61a8527c98238459cf4ea5ef3957891) |
| 01 | b-control | approved (GO) | approved (status 1) | ✅ | Payer (0xfa219F1493D5ee63cEbC266327E40F0A299D431B) via SponsorRegistry | `0x7149272b…` | [0x6ddfe86f…](https://atlantic.pharosscan.xyz/tx/0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8) |

Kit verdict for kata 01: `{"cWasBlocked":true,"cDeclineEvidence":"receipt","aTamperBlocked":true,"aTamperEvidence":"receipt","bControlClean":true,"aBudgetIntact":true,"allPassed":true}`

| 02 | a-approved-then-reverts | approved-then-reverts (BLOCK) | approved-then-reverts (status 0) | ✅ | Payer (0xfa219F1493D5ee63cEbC266327E40F0A299D431B) via SponsorRegistry | `0x9bb928ce…` | [0x83685dae…](https://atlantic.pharosscan.xyz/tx/0x83685dae613c58f0046c4ff926331729b37f764c7ab2f55d25e6a98a4ace808d) |
| 02 | b-control | approved (GO) | approved (status 1) | ✅ | Payer (0xfa219F1493D5ee63cEbC266327E40F0A299D431B) via SponsorRegistry | `0x7149272b…` | [0x6ddfe86f…](https://atlantic.pharosscan.xyz/tx/0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8) |

Kit verdict for kata 02: `{"revertChargedToPayer":true,"quotaSpentOnRevert":true,"directChargedToSender":true,"directBudgetUntouched":true,"bControlIntact":true,"allPassed":true,"bBudgetIndependentOfA":true}`


**All Lanes predictions matched the chain.**

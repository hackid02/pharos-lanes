### Lanes guarded send: two sponsored txs from A, prediction vs chain

`pharos-lanes send --sender A --broadcast` runs the full preflight (GO, all 14 checks pass), signs the 0x53 tx with
exactly the plan it checked (the mined hash equals the dry-run hash), broadcasts, waits, then attributes the receipt
from balances and quota at N-1 → N. Both predictions matched the chain.

The same call was sent twice, changing only `maxFeePerGas`:

| Tx | Block | Type | Status | Outcome | Fee bearer | Fee (PROS) | Sender Δ | Quota Δ |
|---|---|---|---|---|---|---|---|---|
| [`0xb1460e3d…`](https://atlantic.pharosscan.xyz/tx/0xb1460e3d1cc1900b7fbbaa8a920d812a7d35b7054339276e4c9bbd539a7a95b2) | 34412577 | 0x53 | 1 | sponsored-success | **payer** | 0.000034266 | 0.0 | -0.00053477 |
| [`0x2bd413f5…`](https://atlantic.pharosscan.xyz/tx/0x2bd413f58d9170860dec53aff007502a4b88c265d4630295dbbf47553b51c880) | 34412680 | 0x53 | 1 | sponsored-success | **payer** | 0.000034266 | 0.0 | -0.000106954 |

| | maxFeePerGas | Fee paid by payer | Quota reserved (burned) | Calls per 0.02 PROS budget |
|---|---|---|---|---|
| `eth_gasPrice` (the starter kit default) | 10 gwei | 0.000034266 PROS | 0.00053477 PROS | ~37 |
| 2 × baseFee (Lanes default since v0.4.0) | 2 gwei | 0.000034266 PROS | 0.000106954 PROS | ~187 |

**Finding:** the fee is `gasUsed × (baseFee + tip)` = 1 gwei either way, but the quota policy reserves
`gasLimit × maxFeePerGas` and refunds don't restore quota. Signing at `eth_gasPrice` (10 gwei on Atlantic) burns
5× the quota of signing at 2 gwei for the identical fee. Preflight now warns (`fee-reserve`) when maxFeePerGas is
over 4 × baseFee + tip. Both txs are claims `send-10gwei` / `send-2gwei` in `evidence/claims.json`.

### Lanes watch: ChallengeSponsor pool health

C has zero quota by design (the Category A decline boundary), hence the alert.

```
⛔ 2026-12-11T12:18:31.000Z block 34413961 · sponsor 0xfa219F1493D5ee63cEbC266327E40F0A299D431B
   locked 409.995409875 PROS · water ~400.0 (cap 20.0 gwei) · headroom 9.995409875
   last 1000 blocks (15 min): spent 0.0 PROS, 0 tx(s) with sponsor events · runway: no burn measured
   0x53F494772e05f3E967ca8d739f6395D76cD43B3A quota 0.017858276 PROS (~119 call(s))
   0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4 quota 0.00946523 PROS (~63 call(s))
   0x03582AC4EFc6603D419700d297664E9a7B440d13 quota 0.0 PROS (~0 call(s))
   ⛔ 0x03582AC4EFc6603D419700d297664E9a7B440d13 has no quota left for a 0.00015 PROS reserve
```

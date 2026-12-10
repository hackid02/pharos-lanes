### Lanes report: sponsor `0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA`

Target `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` · checked at block 34323269 · Pharos Atlantic (688689)

**Verdict:** ⛔ **SERIALIZED**: senders share a slot that is written; their txs run one after another.

| Sender | willPay | Sponsor slots | Target slots |
|---|---|---|---|
| A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | approved | 2 | 0 |
| B `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` | approved | 2 | 0 |
| C `0x03582AC4EFc6603D419700d297664E9a7B440d13` | approved | 2 | 0 |

| Contract | Slot | Touched by | Scope | Access |
|---|---|---|---|---|
| `0x0d53e57c39b9b7e38ca1fbfb8a9528cba7ec90fa` | `0x0000000000000000000000000000000000000000000000000000000000000000` | sponsor (all checked senders) | shared | written |
| `0x0d53e57c39b9b7e38ca1fbfb8a9528cba7ec90fa` | `0x05e5e18b3306b1cde63baf7577e8722ca920e48f4ce04025c8ace7b956a0617f` | sponsor (A) | per-sender | written |
| `0x0d53e57c39b9b7e38ca1fbfb8a9528cba7ec90fa` | `0xeb508688151758cfa42e416de74d613e093b78a9de946eadfb9106d0db3cd830` | sponsor (B) | per-sender | inferred-written |
| `0x0d53e57c39b9b7e38ca1fbfb8a9528cba7ec90fa` | `0xcf866fc5c57c26d666edb17f5f64b018a7c77f218c4ad470c3e30e80ab02751f` | sponsor (C) | per-sender | written |

**Write evidence** (storage diff, block N-1 → N):

- [`0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d`](https://atlantic.pharosscan.xyz/tx/0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d) (block 34323116): 2 written, 0 unchanged
- [`0xecce05b664ae6c5430b16546cc6b9eab1d59ff05c949cdea77f5ded9ba5f7e92`](https://atlantic.pharosscan.xyz/tx/0xecce05b664ae6c5430b16546cc6b9eab1d59ff05c949cdea77f5ded9ba5f7e92) (block 34323120): 2 written, 0 unchanged

**Conflicts:**

- A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` × B `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4`: `0x0000000000000000000000000000000000000000000000000000000000000000` (written, proven)
- A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` × C `0x03582AC4EFc6603D419700d297664E9a7B440d13`: `0x0000000000000000000000000000000000000000000000000000000000000000` (written, proven)
- B `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` × C `0x03582AC4EFc6603D419700d297664E9a7B440d13`: `0x0000000000000000000000000000000000000000000000000000000000000000` (written, proven)

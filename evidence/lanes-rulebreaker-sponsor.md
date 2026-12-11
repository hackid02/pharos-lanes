### Lanes report: sponsor `0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD`

Target `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` · checked at block 34411899 · Pharos Atlantic (688689)

**Verdict:** ⛔ **SERIALIZED**: senders share a slot that is written; their txs run one after another.

| Sender | willPay | Sponsor slots | Target slots |
|---|---|---|---|
| `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | approved | 4 | 0 |
| `0x03582AC4EFc6603D419700d297664E9a7B440d13` | approved | 4 | 0 |

| Contract | Slot | Touched by | Scope | Access |
|---|---|---|---|---|
| `0x0d46093dbe0a8dd278e4109c771449eab04f6ccd` | `0x0000000000000000000000000000000000000000000000000000000000000000` | sponsor (all checked senders) | shared | written |
| `0x0d46093dbe0a8dd278e4109c771449eab04f6ccd` | `0x0000000000000000000000000000000000000000000000000000000000000001` | sponsor (all checked senders) | shared | written |
| `0x6971878d08a820dcd2ac83a879752788ade4f6c5` | `0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc` | sponsor (all checked senders) | shared | read-only |
| `0x6971878d08a820dcd2ac83a879752788ade4f6c5` | `0xcd5ed15c6e187e77e9aee88184c21f4f2182ab5827cb3b7e07fbedcd63f03300` | sponsor (all checked senders) | shared | read-only |

**Write evidence** (willPay opcode trace = exact SSTORE set; real tx = storage diff, block N-1 → N):

- trace of `0x53F494772e05f3E967ca8d739f6395D76cD43B3A`'s willPay at block 34411869: 2 SSTORE slot(s), 2 read-only (local EVM, matches the node's eth_call)
- trace of `0x03582AC4EFc6603D419700d297664E9a7B440d13`'s willPay at block 34411881: 2 SSTORE slot(s), 2 read-only (local EVM, matches the node's eth_call)
- [`0xaa8e975a8884f526656bee2380d886253b1791e91c653e52b10bd12ec7887f3c`](https://atlantic.pharosscan.xyz/tx/0xaa8e975a8884f526656bee2380d886253b1791e91c653e52b10bd12ec7887f3c) (block 34411564): 2 written, 2 unchanged
- [`0xf7f090f465fc0eac2eeccb99bca57caa523a4c3446352cbde5a231e2da78c229`](https://atlantic.pharosscan.xyz/tx/0xf7f090f465fc0eac2eeccb99bca57caa523a4c3446352cbde5a231e2da78c229) (block 34411567): 2 written, 2 unchanged

**Conflicts:**

- `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` × `0x03582AC4EFc6603D419700d297664E9a7B440d13`: `0x0000000000000000000000000000000000000000000000000000000000000000`, `0x0000000000000000000000000000000000000000000000000000000000000001` (written, proven)

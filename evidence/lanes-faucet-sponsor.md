### Lanes report: sponsor `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356`

Target `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` · checked at block 34323251 · Pharos Atlantic (688689)

**Verdict:** ✅ **PARALLEL-SAFE**: senders touch no shared written slot.

| Sender | willPay | Sponsor slots | Target slots |
|---|---|---|---|
| A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | approved | 3 | 0 |
| B `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` | approved | 3 | 0 |
| C `0x03582AC4EFc6603D419700d297664E9a7B440d13` | approved | 3 | 0 |

| Contract | Slot | Touched by | Scope | Access |
|---|---|---|---|---|
| `0x0873e89858d3b08da1b7bd63a8846a12ffdb1356` | `0x0000000000000000000000000000000000000000000000000000000000000000` | sponsor (all checked senders) | shared | read-only |
| `0x0873e89858d3b08da1b7bd63a8846a12ffdb1356` | `0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc` | sponsor (all checked senders) | shared | read-only |
| `0x0873e89858d3b08da1b7bd63a8846a12ffdb1356` | `0x9bb928ce5607cb68a1207f78b81dc9c829155145e7cbb868fd3c88feeb2667b0` | sponsor (A) | per-sender | inferred-written |
| `0x0873e89858d3b08da1b7bd63a8846a12ffdb1356` | `0x7149272b6ba57d799dee52f3dcf0aa169cb025f813674fa3e5e2c666b138b2f0` | sponsor (B) | per-sender | inferred-written |
| `0x0873e89858d3b08da1b7bd63a8846a12ffdb1356` | `0x40ae79e8942b0e22e88bb0a4da6b8f54fe39c5c1d668810e3eaa1c907ee371f7` | sponsor (C) | per-sender | inferred-written |

**Write evidence** (storage diff, block N-1 → N):

- [`0xc6468be6db73b359786de9a11a3c879127bb4c69739dd06dc5e7d65098d8ffff`](https://atlantic.pharosscan.xyz/tx/0xc6468be6db73b359786de9a11a3c879127bb4c69739dd06dc5e7d65098d8ffff) (block 34309506): 1 written, 2 unchanged
- [`0xf282d379ede5e19188cc8fff18df50401b0b9cf1a4ec2750b50b46e0accab87e`](https://atlantic.pharosscan.xyz/tx/0xf282d379ede5e19188cc8fff18df50401b0b9cf1a4ec2750b50b46e0accab87e) (block 34308734): 1 written, 2 unchanged

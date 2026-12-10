### Lanes report: sponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`

Target `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` · checked at block 34323229 · Pharos Atlantic (688689)

**Verdict:** ✅ **PARALLEL-SAFE**: senders touch no shared written slot.

| Sender | willPay | Sponsor slots | Target slots |
|---|---|---|---|
| A `0x53F494772e05f3E967ca8d739f6395D76cD43B3A` | declined | 2 | 0 |
| B `0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4` | declined | 2 | 0 |
| C `0x03582AC4EFc6603D419700d297664E9a7B440d13` | declined | 2 | 0 |

| Contract | Slot | Touched by | Scope | Access |
|---|---|---|---|---|
| `0xfa219f1493d5ee63cebc266327e40f0a299d431b` | `0x0000000000000000000000000000000000000000000000000000000000000001` | sponsor (all checked senders) | shared | read-only |
| `0xfa219f1493d5ee63cebc266327e40f0a299d431b` | `0x9bb928ce5607cb68a1207f78b81dc9c829155145e7cbb868fd3c88feeb2667b0` | sponsor (A) | per-sender | inferred-written |
| `0xfa219f1493d5ee63cebc266327e40f0a299d431b` | `0x7149272b6ba57d799dee52f3dcf0aa169cb025f813674fa3e5e2c666b138b2f0` | sponsor (B) | per-sender | inferred-written |
| `0xfa219f1493d5ee63cebc266327e40f0a299d431b` | `0x40ae79e8942b0e22e88bb0a4da6b8f54fe39c5c1d668810e3eaa1c907ee371f7` | sponsor (C) | per-sender | inferred-written |

**Write evidence** (storage diff, block N-1 → N):

- [`0xcf0e6e83a1ed0b5b648de967c84c207f1c039dab919ae11b5135cebe7b59229e`](https://atlantic.pharosscan.xyz/tx/0xcf0e6e83a1ed0b5b648de967c84c207f1c039dab919ae11b5135cebe7b59229e) (block 34319136): 1 written, 1 unchanged
- [`0x8b81ee510a646c55291f236f3a45c5d60a7b52d53d38ecd19652c286f96a777b`](https://atlantic.pharosscan.xyz/tx/0x8b81ee510a646c55291f236f3a45c5d60a7b52d53d38ecd19652c286f96a777b) (block 34319122): 1 written, 1 unchanged
- [`0x360331d8378682b916dac087615945f169c661afda28ae8bb32a0017e679cad5`](https://atlantic.pharosscan.xyz/tx/0x360331d8378682b916dac087615945f169c661afda28ae8bb32a0017e679cad5) (block 34318311): 1 written, 1 unchanged

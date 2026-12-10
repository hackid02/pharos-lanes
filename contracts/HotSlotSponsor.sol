// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title HotSlotSponsor — a deliberately "hot slot" sponsor policy, used as a Lanes test fixture.
 * @notice It follows the identity rule (ctx.sender == msg.sender), but every approval also bumps a
 *         GLOBAL counter. That slot joins the write set of every sponsored tx, so Pharos must run
 *         all of this sponsor's txs one after another. `pharos-lanes check` should report SERIALIZED.
 *         Not funded in the registry: it is only ever called directly, never used as a real payer.
 */
contract HotSlotSponsor {
    struct Call { address to; uint256 value; bytes data; }
    struct PaymentContext {
        uint256 chainId;
        address sender;
        uint64 nonce;
        uint64 gasLimit;
        uint256 maxFeePerGas;
        uint256 effectivePriorityFeePerGas;
        Call[] calls;
        bytes payerData;
    }

    uint256 public totalSponsored;                 // slot 0 — shared by every sender (the bug)
    mapping(address => uint256) public usedBySender; // slot 1 mapping — per-sender (fine)

    function willPay(PaymentContext calldata ctx) external returns (bool) {
        if (ctx.sender != msg.sender) return false;
        if (ctx.chainId != block.chainid) return false;
        unchecked {
            totalSponsored += 1;
            usedBySender[msg.sender] += 1;
        }
        return true;
    }
}

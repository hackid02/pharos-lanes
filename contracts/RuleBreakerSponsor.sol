// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IPausable { function paused() external view returns (bool); }

/**
 * @title RuleBreakerSponsor — a Lanes test fixture that breaks the kit's SPONSOR_POLICY_NOTES on purpose.
 * @notice Every line marked BUG is a rule from docs/SPONSOR_POLICY_NOTES.md that `pharos-lanes audit` must flag:
 *         - no `ctx.sender == msg.sender` check: anyone can describe someone else's tx;
 *         - reads block.timestamp and block.number: nodes can reach different decisions;
 *         - makes an external call (to the SponsorRegistry) inside willPay;
 *         - one global counter: every sponsored tx writes the same slot (serialized);
 *         - no gasLimit cap and no value check: an inflated gasLimit burns quota.
 *         Not funded in the registry: it is only ever called directly, never used as a real payer.
 */
contract RuleBreakerSponsor {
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

    address public immutable registry;
    uint256 public totalSponsored;   // slot 0 — BUG: shared by every sender
    uint256 public lastBlock;        // slot 1 — BUG: shared and block-dependent
    uint256 public immutable openUntil;

    constructor(address registry_, uint256 openUntil_) {
        registry = registry_;
        openUntil = openUntil_;
    }

    function willPay(PaymentContext calldata ctx) external returns (bool) {
        // BUG: no `if (ctx.sender != msg.sender) return false;`
        if (block.timestamp > openUntil) return false;      // BUG: clock read
        if (IPausable(registry).paused()) return false;      // BUG: external call
        totalSponsored += 1;                                  // BUG: hot slot
        lastBlock = block.number;                             // BUG: block read + hot slot
        return ctx.calls.length > 0;                          // BUG: no gas cap / value check
    }
}

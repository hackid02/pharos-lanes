// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title BudgetSponsor — test fixture with ChallengeSponsor's quota rule, for `pharos-lanes edge`.
 * @notice Per-sender budget; approval reserves gasLimit × maxFeePerGas and needs reserve ≤ remaining
 *         (equality approved). Gas cap 300,000. Budgets are set in the constructor. Never deployed as a payer:
 *         it only runs in the in-memory test node.
 */
contract BudgetSponsor {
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

    uint64 public constant MAX_GAS = 300_000;
    mapping(address => uint256) public remainingBudgetWei;

    constructor(address[] memory accounts, uint256[] memory budgets) {
        for (uint256 i = 0; i < accounts.length; i++) remainingBudgetWei[accounts[i]] = budgets[i];
    }

    function willPay(PaymentContext calldata ctx) external returns (bool) {
        if (ctx.sender != msg.sender) return false;
        if (ctx.chainId != block.chainid || ctx.calls.length != 1 || ctx.calls[0].value != 0) return false;
        if (ctx.gasLimit > MAX_GAS) return false;
        uint256 reserve = uint256(ctx.gasLimit) * ctx.maxFeePerGas;
        uint256 available = remainingBudgetWei[msg.sender];
        if (available == 0 || available < reserve) return false;
        remainingBudgetWei[msg.sender] = available - reserve;
        return true;
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title ShardedSponsor — HotSlotSponsor with the hot slot fixed. The "after" half of the Lanes before/after pair.
 * @notice Same policy shape as HotSlotSponsor, minus the global counter:
 *         - metering is per-sender (mapping slot keyed by msg.sender) — a sender's own txs are already
 *           ordered by nonce, so this costs no parallelism;
 *         - the global total is an EVENT, aggregated off-chain — events never join the write set.
 *         It also adds the kit's baseline protections (identity, chain, single call, value 0, gas cap).
 *         `pharos-lanes check` reports PARALLEL-SAFE; `pharos-lanes audit` passes every rule.
 *         Not funded in the registry: it is only ever called directly, never used as a real payer.
 */
contract ShardedSponsor {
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
    mapping(address => uint256) public usedBySender; // slot 0 mapping — one slot per sender

    event Sponsored(address indexed sender, uint64 nonce, uint64 gasLimit);

    function willPay(PaymentContext calldata ctx) external returns (bool) {
        if (ctx.sender != msg.sender) return false;
        if (ctx.chainId != block.chainid) return false;
        if (ctx.calls.length != 1) return false;
        if (ctx.calls[0].value != 0) return false;
        if (ctx.gasLimit > MAX_GAS) return false;
        unchecked { usedBySender[msg.sender] += 1; }
        emit Sponsored(msg.sender, ctx.nonce, ctx.gasLimit);
        return true;
    }
}

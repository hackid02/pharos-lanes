// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// Shared helpers: build a PaymentContext the way the Pharos node does, and record willPay's write set.
/// All three fixtures declare identical Call / PaymentContext structs, so the ABI encoding is the same.
abstract contract SponsorTest is Test {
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

    address internal constant TARGET = 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983; // ReferenceApp
    bytes internal constant RUN1 = abi.encodeWithSelector(0xa444f5e9, uint256(1));  // run(1)
    bytes4 internal constant WILL_PAY = 0x1e0cf379;
    address internal A = makeAddr("A");
    address internal B = makeAddr("B");
    address internal C = makeAddr("C");

    function ctx(address sender) internal view returns (PaymentContext memory c) {
        Call[] memory calls = new Call[](1);
        calls[0] = Call(TARGET, 0, RUN1);
        c = PaymentContext(block.chainid, sender, 1, 150_000, 1 gwei, 0, calls, "");
    }

    /// Call willPay as `from` (msg.sender == recovered sender, as the node does). Returns the raw return data.
    function willPay(address sponsor, address from, PaymentContext memory c) internal returns (bool ok, bytes memory ret) {
        vm.prank(from);
        (ok, ret) = sponsor.call(abi.encodeWithSelector(WILL_PAY, c));
    }

    function approves(address sponsor, address from, PaymentContext memory c) internal returns (bool) {
        (bool ok, bytes memory ret) = willPay(sponsor, from, c);
        // Pharos counts only exactly 32 bytes ending in 0x01 as approval.
        return ok && ret.length == 32 && uint256(bytes32(ret)) == 1;
    }

    /// The storage slots willPay WRITES for this sender: the slots it adds to the tx's write set.
    function writeSet(address sponsor, address from, PaymentContext memory c) internal returns (bytes32[] memory writes) {
        vm.record();
        willPay(sponsor, from, c);
        (, writes) = vm.accesses(sponsor);
    }

    function shares(bytes32[] memory x, bytes32[] memory y) internal pure returns (bool) {
        for (uint256 i; i < x.length; i++) for (uint256 j; j < y.length; j++) if (x[i] == y[j]) return true;
        return false;
    }

    function has(bytes32[] memory x, bytes32 slot) internal pure returns (bool) {
        for (uint256 i; i < x.length; i++) if (x[i] == slot) return true;
        return false;
    }
}

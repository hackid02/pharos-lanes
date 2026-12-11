// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SponsorTest} from "./Base.t.sol";
import {HotSlotSponsor} from "../../contracts/HotSlotSponsor.sol";
import {ShardedSponsor} from "../../contracts/ShardedSponsor.sol";
import {RuleBreakerSponsor, IPausable} from "../../contracts/RuleBreakerSponsor.sol";

/// Mirrors what `pharos-lanes audit` / `check` prove on-chain, at the Solidity level:
/// write sets via vm.record/vm.accesses (= the slots that join each tx's write set), identity, caps, clock, calls.

contract HotSlotSponsorTest is SponsorTest {
    HotSlotSponsor s;
    function setUp() public { s = new HotSlotSponsor(); }

    function test_approvesSenderDescribingItself() public {
        assertTrue(approves(address(s), A, ctx(A)));
    }

    function test_declinesSpoofedSender() public {
        assertFalse(approves(address(s), A, ctx(B)));
    }

    /// The bug Lanes catches: slot 0 (totalSponsored) is in EVERY sender's write set → SERIALIZED.
    function test_everySenderWritesGlobalSlot0() public {
        bytes32[] memory wa = writeSet(address(s), A, ctx(A));
        bytes32[] memory wc = writeSet(address(s), C, ctx(C));
        assertTrue(has(wa, bytes32(0)) && has(wc, bytes32(0)), "slot 0 written by both");
        assertTrue(shares(wa, wc), "write sets overlap: txs through this payer serialize");
        assertEq(s.totalSponsored(), 2);
    }

    /// Fuzz: ANY two distinct senders conflict.
    function testFuzz_anyTwoSendersConflict(address x, address y) public {
        vm.assume(x != y && x != address(0) && y != address(0));
        assertTrue(shares(writeSet(address(s), x, ctx(x)), writeSet(address(s), y, ctx(y))));
    }

    /// Missing protections that `audit` flags as WARN.
    function test_noGasCapNoValueCheck() public {
        PaymentContext memory c = ctx(A);
        c.gasLimit = 30_000_000;
        assertTrue(approves(address(s), A, c), "30M gasLimit approved");
        c = ctx(A);
        c.calls[0].value = 1;
        assertTrue(approves(address(s), A, c), "value-bearing call approved");
    }
}

contract ShardedSponsorTest is SponsorTest {
    ShardedSponsor s;
    function setUp() public { s = new ShardedSponsor(); }

    function test_approvesWellFormedCall() public {
        assertTrue(approves(address(s), A, ctx(A)));
        assertEq(s.usedBySender(A), 1);
    }

    /// The fix: each sender writes exactly one slot, its own mapping entry; no global slot.
    function test_writeSetIsOneOwnSlot() public {
        bytes32[] memory wa = writeSet(address(s), A, ctx(A));
        assertEq(wa.length, 1);
        assertEq(wa[0], keccak256(abi.encode(A, uint256(0))), "usedBySender[A]");
        assertFalse(has(wa, bytes32(0)));
    }

    /// Fuzz: ANY two distinct senders have disjoint write sets → PARALLEL-SAFE.
    function testFuzz_distinctSendersNeverConflict(address x, address y) public {
        vm.assume(x != y);
        assertFalse(shares(writeSet(address(s), x, ctx(x)), writeSet(address(s), y, ctx(y))));
    }

    function test_declinesSpoofedSender() public { assertFalse(approves(address(s), A, ctx(B))); }

    function test_declinesWrongChain() public {
        PaymentContext memory c = ctx(A);
        c.chainId = 1;
        assertFalse(approves(address(s), A, c));
    }

    function test_declinesValue() public {
        PaymentContext memory c = ctx(A);
        c.calls[0].value = 1;
        assertFalse(approves(address(s), A, c));
    }

    function test_declinesBatch() public {
        PaymentContext memory c = ctx(A);
        Call[] memory two = new Call[](2);
        two[0] = c.calls[0];
        two[1] = c.calls[0];
        c.calls = two;
        assertFalse(approves(address(s), A, c));
    }

    /// Fuzz the gas cap boundary: approve iff gasLimit <= MAX_GAS.
    function testFuzz_gasCapBoundary(uint64 gasLimit) public {
        PaymentContext memory c = ctx(A);
        c.gasLimit = gasLimit;
        assertEq(approves(address(s), A, c), gasLimit <= s.MAX_GAS());
    }

    /// A declined call writes nothing (and Pharos rolls back declined writes anyway).
    function test_declineWritesNothing() public {
        assertEq(writeSet(address(s), A, ctx(B)).length, 0);
    }

    /// Metering via an event: events don't join the write set.
    function test_emitsSponsoredEvent() public {
        vm.expectEmit(true, false, false, true, address(s));
        emit ShardedSponsor.Sponsored(A, 1, 150_000);
        willPay(address(s), A, ctx(A));
    }

    function test_returnsCanonicalTrue() public {
        (bool ok, bytes memory ret) = willPay(address(s), A, ctx(A));
        assertTrue(ok);
        assertEq(ret, abi.encode(true));
    }
}

contract MockRegistry is IPausable {
    bool public paused;
    function setPaused(bool p) external { paused = p; }
}

contract RuleBreakerSponsorTest is SponsorTest {
    RuleBreakerSponsor s;
    MockRegistry reg;
    uint256 constant OPEN_UNTIL = 2_000_000_000;

    function setUp() public {
        vm.warp(1_765_000_000);
        reg = new MockRegistry();
        s = new RuleBreakerSponsor(address(reg), OPEN_UNTIL);
    }

    function test_approvesSpoofedSender() public {
        assertTrue(approves(address(s), A, ctx(B)), "no ctx.sender == msg.sender check");
    }

    /// Nondeterminism: the same tx flips from approved to declined only because of block.timestamp.
    function test_decisionDependsOnClock() public {
        assertTrue(approves(address(s), A, ctx(A)));
        vm.warp(OPEN_UNTIL + 1);
        assertFalse(approves(address(s), A, ctx(A)));
    }

    /// External call: the decision depends on another contract's state.
    function test_decisionDependsOnExternalContract() public {
        vm.expectCall(address(reg), abi.encodeCall(IPausable.paused, ()));
        assertTrue(approves(address(s), A, ctx(A)));
        reg.setPaused(true);
        assertFalse(approves(address(s), A, ctx(A)));
    }

    /// Writes block.number into shared slot 1: the stored value differs per block.
    function test_writesBlockNumber() public {
        vm.roll(12345);
        willPay(address(s), A, ctx(A));
        assertEq(s.lastBlock(), 12345);
    }

    function test_twoGlobalSlotsShared() public {
        bytes32[] memory wa = writeSet(address(s), A, ctx(A));
        bytes32[] memory wc = writeSet(address(s), C, ctx(C));
        for (uint256 i; i < 2; i++) assertTrue(has(wa, bytes32(i)) && has(wc, bytes32(i)));
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SponsorTest} from "./Base.t.sol";
import {HotSlotSponsor} from "../../contracts/HotSlotSponsor.sol";
import {ShardedSponsor} from "../../contracts/ShardedSponsor.sol";

/// Fork tests against live Pharos Atlantic: the DEPLOYED fixtures are the source in contracts/,
/// and the live sponsors behave as `pharos-lanes audit` reports.
///   forge test --match-contract Fork --fork-url https://atlantic.dplabs-internal.com -vv
/// Skipped when no fork URL is given (plain `forge test` stays offline).
contract ForkTest is SponsorTest {
    address constant HOTSLOT = 0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA;
    address constant SHARDED = 0x7776Ae8a16DF6cFA8B97Bc30909a88a0eE1d92a3;
    address constant CHALLENGE = 0xfa219F1493D5ee63cEbC266327E40F0A299D431B;
    address constant FAUCET = 0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356;
    // Our cohort wallets (read-only here: nothing is sent; pranks only exist in the local fork).
    address constant WA = 0x53F494772e05f3E967ca8d739f6395D76cD43B3A;
    address constant WC = 0x03582AC4EFc6603D419700d297664E9a7B440d13;

    modifier onFork() {
        if (block.chainid != 688689 || HOTSLOT.code.length == 0) { vm.skip(true); }
        _;
    }

    /// Executable code is identical. Only solc's CBOR metadata trailer may differ: it hashes the source *path*,
    /// and the deploy script (solc-js) names the file `X.sol` while forge uses `contracts/X.sol`.
    function test_deployedBytecodeMatchesSource() public onFork {
        assertEq(keccak256(stripMetadata(HOTSLOT.code)), keccak256(stripMetadata(type(HotSlotSponsor).runtimeCode)), "HotSlotSponsor");
        assertEq(keccak256(stripMetadata(SHARDED.code)), keccak256(stripMetadata(type(ShardedSponsor).runtimeCode)), "ShardedSponsor");
    }

    function stripMetadata(bytes memory code) internal pure returns (bytes memory out) {
        uint256 n = code.length;
        uint256 meta = (uint256(uint8(code[n - 2])) << 8) | uint256(uint8(code[n - 1]));
        out = new bytes(n - meta - 2);
        for (uint256 i; i < out.length; i++) out[i] = code[i];
    }

    function test_liveHotSlotSerializes() public onFork {
        assertTrue(shares(writeSet(HOTSLOT, WA, ctx(WA)), writeSet(HOTSLOT, WC, ctx(WC))));
    }

    function test_liveShardedIsParallelSafe() public onFork {
        assertFalse(shares(writeSet(SHARDED, WA, ctx(WA)), writeSet(SHARDED, WC, ctx(WC))));
    }

    /// ChallengeSponsor: A (has quota) approved; each approval writes only that sender's slot.
    function test_liveChallengeSponsorPerSenderWrites() public onFork {
        assertTrue(approves(CHALLENGE, WA, ctx(WA)));
        bytes32[] memory w = writeSet(CHALLENGE, WA, ctx(WA));
        assertEq(w.length, 1, "one slot: A's remainingBudgetWei");
        assertFalse(has(w, bytes32(uint256(1))), "shared config slot 1 is read-only");
        assertFalse(approves(CHALLENGE, WC, ctx(WC)), "C has zero quota: declined");
    }

    /// FaucetSponsor reads block.timestamp (daily allowance): the same call, a day later,
    /// writes a different value to the same per-sender slot. `audit` reports this as a determinism FAIL.
    function test_liveFaucetIsClockDependent() public onFork {
        uint256 snap = vm.snapshotState();
        bytes32[] memory w = writeSet(FAUCET, WA, ctx(WA));
        require(w.length > 0, "faucet writes per-sender state");
        bytes32 slot = w[w.length - 1];
        bytes32 today = vm.load(FAUCET, slot);
        vm.revertToState(snap);
        vm.warp(block.timestamp + 1 days);
        willPay(FAUCET, WA, ctx(WA));
        assertTrue(vm.load(FAUCET, slot) != today, "value written depends on the day");
    }
}

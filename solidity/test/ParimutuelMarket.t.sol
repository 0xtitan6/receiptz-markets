// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {ParimutuelMarket} from "../src/ParimutuelMarket.sol";

contract Reenterer {
    ParimutuelMarket public market;
    uint256 public id;

    constructor(ParimutuelMarket m) {
        market = m;
    }

    function buy(uint256 marketId, bool yes) external payable {
        id = marketId;
        market.buy{value: msg.value}(marketId, yes);
    }

    function redeem() external {
        market.redeem(id);
    }

    receive() external payable {
        market.redeem(id);
    }
}


/// Winner that cannot receive HBAR (no receive/fallback).
contract NoReceive {
    function buy(ParimutuelMarket m, uint256 id, bool yes) external payable {
        m.buy{value: msg.value}(id, yes);
    }

    function redeem(ParimutuelMarket m, uint256 id) external returns (uint256) {
        return m.redeem(id);
    }
}

/// Re-enters redeem on a DIFFERENT market, so only the nonReentrant guard can stop it.
contract CrossReenterer {
    ParimutuelMarket public market;
    uint256 public first;
    uint256 public second;
    bool public entered;

    constructor(ParimutuelMarket m) {
        market = m;
    }

    function buy(uint256 id, bool yes) external payable {
        market.buy{value: msg.value}(id, yes);
    }

    function attack(uint256 a, uint256 b) external {
        first = a;
        second = b;
        market.redeem(a);
    }

    receive() external payable {
        if (!entered) {
            entered = true;
            market.redeem(second);
        }
    }
}

contract ParimutuelMarketTest is Test {
    ParimutuelMarket market;
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address carol = address(0xC0FFEE);
    uint64 closeTime;

    function setUp() public {
        market = new ParimutuelMarket();
        closeTime = uint64(block.timestamp + 1 days);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);
    }

    function _create() internal returns (uint256) {
        return market.createMarket("Will CPI rise?", "first print rules", closeTime);
    }

    function test_CreateOnlyOwner() public {
        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.NotOwner.selector);
        market.createMarket("q", "r", closeTime);
    }

    function test_CreateRejectsPastClose() public {
        vm.expectRevert(ParimutuelMarket.MarketClosed.selector);
        market.createMarket("q", "r", uint64(block.timestamp));
    }

    function test_EmptyPriceIsHalf() public {
        uint256 id = _create();
        assertEq(market.impliedYesPrice(id), 0.5e18);
    }

    function test_ImpliedPrice() public {
        uint256 id = _create();
        vm.prank(alice);
        market.buy{value: 3 ether}(id, true);
        vm.prank(bob);
        market.buy{value: 1 ether}(id, false);
        assertEq(market.impliedYesPrice(id), 0.75e18);
    }

    function test_BuyRejectsZeroAndAfterClose() public {
        uint256 id = _create();
        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.ZeroAmount.selector);
        market.buy(id, true);
        vm.warp(closeTime);
        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.MarketClosed.selector);
        market.buy{value: 1 ether}(id, true);
    }

    function test_UnknownMarket() public {
        vm.expectRevert(ParimutuelMarket.UnknownMarket.selector);
        market.impliedYesPrice(1);
    }

    function test_ResolveRules() public {
        uint256 id = _create();
        vm.prank(alice);
        market.buy{value: 1 ether}(id, true);
        vm.expectRevert(ParimutuelMarket.TooEarly.selector);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        vm.warp(closeTime);
        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.NotOwner.selector);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        vm.expectRevert(ParimutuelMarket.BadOutcome.selector);
        market.resolve(id, ParimutuelMarket.Outcome.Unresolved);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        vm.expectRevert(ParimutuelMarket.AlreadyResolved.selector);
        market.resolve(id, ParimutuelMarket.Outcome.No);
    }

    function test_WinnersSplitPot() public {
        uint256 id = _create();
        vm.prank(alice);
        market.buy{value: 3 ether}(id, true);
        vm.prank(carol);
        market.buy{value: 1 ether}(id, true);
        vm.prank(bob);
        market.buy{value: 4 ether}(id, false);
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);

        uint256 before = alice.balance;
        vm.prank(alice);
        market.redeem(id);
        assertEq(alice.balance - before, 6 ether);

        before = carol.balance;
        vm.prank(carol);
        market.redeem(id);
        assertEq(carol.balance - before, 2 ether);

        vm.prank(bob);
        vm.expectRevert(ParimutuelMarket.NothingToRedeem.selector);
        market.redeem(id);

        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.AlreadyRedeemed.selector);
        market.redeem(id);
        assertEq(address(market).balance, 0);
    }

    function test_EmptyWinningSideVoids() public {
        uint256 id = _create();
        vm.prank(bob);
        market.buy{value: 2 ether}(id, false);
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        (,,, ParimutuelMarket.Outcome outcome,,,) = market.getMarket(id);
        assertEq(uint8(outcome), uint8(ParimutuelMarket.Outcome.Void));
        uint256 before = bob.balance;
        vm.prank(bob);
        market.redeem(id);
        assertEq(bob.balance - before, 2 ether);
    }

    function test_VoidRefundsBothSides() public {
        uint256 id = _create();
        vm.startPrank(alice);
        market.buy{value: 1 ether}(id, true);
        market.buy{value: 2 ether}(id, false);
        vm.stopPrank();
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.Void);
        uint256 before = alice.balance;
        vm.prank(alice);
        market.redeem(id);
        assertEq(alice.balance - before, 3 ether);
    }

    function test_RedeemBeforeResolve() public {
        uint256 id = _create();
        vm.prank(alice);
        market.buy{value: 1 ether}(id, true);
        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.NotResolved.selector);
        market.redeem(id);
    }

    function test_ReentrancyBlocked() public {
        uint256 id = _create();
        Reenterer attacker = new Reenterer(market);
        attacker.buy{value: 1 ether}(id, true);
        vm.prank(bob);
        market.buy{value: 1 ether}(id, false);
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        vm.expectRevert(ParimutuelMarket.TransferFailed.selector);
        attacker.redeem();
    }

    /// The pot always covers every winner's payout, with at most rounding dust left.
    function testFuzz_Solvent(uint96 a, uint96 b, uint96 c, bool yesWins) public {
        vm.assume(a > 0 && b > 0 && c > 0);
        uint256 id = _create();
        vm.deal(alice, a);
        vm.deal(bob, b);
        vm.deal(carol, c);
        vm.prank(alice);
        market.buy{value: a}(id, true);
        vm.prank(carol);
        market.buy{value: c}(id, true);
        vm.prank(bob);
        market.buy{value: b}(id, false);
        vm.warp(closeTime);
        market.resolve(id, yesWins ? ParimutuelMarket.Outcome.Yes : ParimutuelMarket.Outcome.No);
        if (yesWins) {
            vm.prank(alice);
            market.redeem(id);
            vm.prank(carol);
            market.redeem(id);
        } else {
            vm.prank(bob);
            market.redeem(id);
        }
        assertLe(address(market).balance, 2);
    }

    // ---- Added after the Dec 5 audit. Amounts in tinybars (1 HBAR = 1e8), as on Hedera. ----

    uint256 constant HBAR = 1e8;

    function test_TransferOwnership() public {
        address next = address(0xBEEF);
        vm.expectEmit(true, true, false, false);
        emit ParimutuelMarket.OwnerChanged(address(this), next);
        market.transferOwnership(next);
        assertEq(market.owner(), next);
        vm.expectRevert(ParimutuelMarket.NotOwner.selector);
        market.createMarket("q", "r", closeTime);
        vm.prank(next);
        market.createMarket("q", "r", closeTime);
    }

    function test_TransferOwnershipOnlyOwner() public {
        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.NotOwner.selector);
        market.transferOwnership(alice);
    }

    /// Known limitation (see README): no zero-address check, so this locks owner functions for good.
    function test_TransferOwnershipToZeroLocksOwnerFunctions() public {
        uint256 id = _create();
        market.transferOwnership(address(0));
        vm.warp(closeTime);
        vm.expectRevert(ParimutuelMarket.NotOwner.selector);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
    }

    function test_EmptyNoSideVoidsOnNo() public {
        uint256 id = _create();
        vm.prank(alice);
        market.buy{value: 2 * HBAR}(id, true);
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.No);
        (,,, ParimutuelMarket.Outcome outcome,,,) = market.getMarket(id);
        assertEq(uint256(outcome), uint256(ParimutuelMarket.Outcome.Void));
        vm.prank(alice);
        assertEq(market.redeem(id), 2 * HBAR);
    }

    function test_EmptyMarketVoidsAndNothingToRedeem() public {
        uint256 id = _create();
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        vm.prank(alice);
        vm.expectRevert(ParimutuelMarket.NothingToRedeem.selector);
        market.redeem(id);
    }

    function test_OwnerVoidRefundsExactStakes() public {
        uint256 id = _create();
        vm.prank(alice);
        market.buy{value: 3 * HBAR}(id, true);
        vm.prank(bob);
        market.buy{value: 1 * HBAR}(id, false);
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.Void);
        vm.prank(alice);
        assertEq(market.redeem(id), 3 * HBAR);
        vm.prank(bob);
        assertEq(market.redeem(id), 1 * HBAR);
        assertEq(address(market).balance, 0);
    }

    function test_BothSidesStakerUnderYesAndNo() public {
        uint256 a = _create();
        uint256 b = _create();
        for (uint256 i = 0; i < 2; i++) {
            uint256 id = i == 0 ? a : b;
            vm.startPrank(alice);
            market.buy{value: 2 * HBAR}(id, true);
            market.buy{value: 1 * HBAR}(id, false);
            vm.stopPrank();
            vm.prank(bob);
            market.buy{value: 1 * HBAR}(id, false);
        }
        vm.warp(closeTime);
        market.resolve(a, ParimutuelMarket.Outcome.Yes);
        market.resolve(b, ParimutuelMarket.Outcome.No);
        // Pot 4 HBAR. YES wins: alice holds all 2 of the YES pool. NO wins: alice holds 1 of 2.
        assertEq(market.payoutOf(a, alice), 4 * HBAR);
        assertEq(market.payoutOf(b, alice), 2 * HBAR);
        assertEq(market.payoutOf(b, bob), 2 * HBAR);
    }

    function test_BuyOneSecondBeforeClose() public {
        uint256 id = _create();
        vm.warp(closeTime - 1);
        vm.prank(alice);
        market.buy{value: HBAR}(id, true);
        (,,,, uint256 yesPool,,) = market.getMarket(id);
        assertEq(yesPool, HBAR);
    }

    function test_UnknownIdsRevertEverywhere() public {
        uint256 id = _create();
        uint256[2] memory bad = [uint256(0), id + 1];
        for (uint256 i = 0; i < 2; i++) {
            vm.expectRevert(ParimutuelMarket.UnknownMarket.selector);
            market.buy{value: HBAR}(bad[i], true);
            vm.expectRevert(ParimutuelMarket.UnknownMarket.selector);
            market.resolve(bad[i], ParimutuelMarket.Outcome.Yes);
            vm.expectRevert(ParimutuelMarket.UnknownMarket.selector);
            market.redeem(bad[i]);
            vm.expectRevert(ParimutuelMarket.UnknownMarket.selector);
            market.payoutOf(bad[i], alice);
            vm.expectRevert(ParimutuelMarket.UnknownMarket.selector);
            market.getMarket(bad[i]);
        }
    }

    function test_MarketsAreIndependent() public {
        uint256 a = _create();
        uint256 b = _create();
        assertEq(market.marketCount(), 2);
        vm.prank(alice);
        market.buy{value: 2 * HBAR}(a, true);
        vm.prank(alice);
        market.buy{value: 5 * HBAR}(b, true);
        vm.prank(bob);
        market.buy{value: 1 * HBAR}(b, false);
        vm.warp(closeTime);
        market.resolve(a, ParimutuelMarket.Outcome.Yes);
        vm.prank(alice);
        assertEq(market.redeem(a), 2 * HBAR);
        // Market b is untouched and alice can still redeem there.
        assertEq(address(market).balance, 6 * HBAR);
        market.resolve(b, ParimutuelMarket.Outcome.Yes);
        vm.prank(alice);
        assertEq(market.redeem(b), 6 * HBAR);
        assertEq(address(market).balance, 0);
    }

    function test_WinnerThatCannotReceiveCanRetry() public {
        uint256 id = _create();
        NoReceive w = new NoReceive();
        vm.deal(address(this), 10 * HBAR);
        w.buy{value: HBAR}(market, id, true);
        vm.prank(bob);
        market.buy{value: HBAR}(id, false);
        vm.warp(closeTime);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        vm.expectRevert(ParimutuelMarket.TransferFailed.selector);
        w.redeem(market, id);
        // The failed send rolled back the redeemed flag; the claim is still there.
        assertFalse(market.redeemed(id, address(w)));
        assertEq(market.payoutOf(id, address(w)), 2 * HBAR);
    }

    /// Re-entering a different market can only be stopped by nonReentrant (not AlreadyRedeemed).
    function test_ReentrancyGuardAcrossMarkets() public {
        uint256 a = _create();
        uint256 b = _create();
        CrossReenterer r = new CrossReenterer(market);
        vm.deal(address(r), 10 * HBAR);
        r.buy{value: HBAR}(a, true);
        r.buy{value: HBAR}(b, true);
        vm.prank(bob);
        market.buy{value: HBAR}(a, false);
        vm.prank(bob);
        market.buy{value: HBAR}(b, false);
        vm.warp(closeTime);
        market.resolve(a, ParimutuelMarket.Outcome.Yes);
        market.resolve(b, ParimutuelMarket.Outcome.Yes);
        // The nested redeem(b) reverts with Reentrancy, so the payout call fails.
        vm.expectRevert(ParimutuelMarket.TransferFailed.selector);
        r.attack(a, b);
        assertEq(address(market).balance, 4 * HBAR);
    }

    function test_EventsAndGetMarket() public {
        vm.expectEmit(true, false, false, true);
        emit ParimutuelMarket.MarketCreated(1, "Will CPI rise?", closeTime);
        uint256 id = _create();
        vm.expectEmit(true, true, false, true);
        emit ParimutuelMarket.Bought(id, alice, true, 3 * HBAR, 3 * HBAR, 0);
        vm.prank(alice);
        market.buy{value: 3 * HBAR}(id, true);
        vm.prank(bob);
        market.buy{value: 1 * HBAR}(id, false);
        (string memory q, string memory r, uint64 close, ParimutuelMarket.Outcome o, uint256 y, uint256 n, uint256 p) =
            market.getMarket(id);
        assertEq(q, "Will CPI rise?");
        assertEq(r, "first print rules");
        assertEq(close, closeTime);
        assertEq(uint256(o), uint256(ParimutuelMarket.Outcome.Unresolved));
        assertEq(y, 3 * HBAR);
        assertEq(n, 1 * HBAR);
        assertEq(p, 0.75e18);
        vm.warp(closeTime);
        vm.expectEmit(true, false, false, true);
        emit ParimutuelMarket.Resolved(id, ParimutuelMarket.Outcome.Yes);
        market.resolve(id, ParimutuelMarket.Outcome.Yes);
        vm.expectEmit(true, true, false, true);
        emit ParimutuelMarket.Redeemed(id, alice, 4 * HBAR);
        vm.prank(alice);
        market.redeem(id);
    }

    /// Many buyers, amounts down to 1 tinybar: everyone redeems, leftover dust is below one tinybar per winner.
    function testFuzz_ManyBuyersSolvent(uint256 seed, uint8 outcomeRaw) public {
        uint256 id = _create();
        uint256 n = 8;
        address[] memory users = new address[](n);
        bool[] memory sides = new bool[](n);
        for (uint256 i = 0; i < n; i++) {
            users[i] = address(uint160(0x1000 + i));
            sides[i] = uint256(keccak256(abi.encode(seed, i, "side"))) % 2 == 0;
            uint256 amount = 1 + (uint256(keccak256(abi.encode(seed, i))) % (50 * HBAR));
            vm.deal(users[i], amount);
            vm.prank(users[i]);
            market.buy{value: amount}(id, sides[i]);
        }
        ParimutuelMarket.Outcome outcome = ParimutuelMarket.Outcome(1 + (outcomeRaw % 3));
        vm.warp(closeTime);
        market.resolve(id, outcome);
        (,,, ParimutuelMarket.Outcome finalOutcome,,,) = market.getMarket(id);
        uint256 winners;
        for (uint256 i = 0; i < n; i++) {
            if (market.payoutOf(id, users[i]) == 0) continue;
            winners++;
            vm.prank(users[i]);
            market.redeem(id);
        }
        if (finalOutcome == ParimutuelMarket.Outcome.Void) assertEq(address(market).balance, 0);
        else assertLe(address(market).balance, winners);
    }
}

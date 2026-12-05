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
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title ParimutuelMarket
/// @notice Minimal YES/NO parimutuel for scheduled economic releases, settled in HBAR.
///
/// Each market has two pools. Buying YES or NO adds HBAR to that pool. After the
/// owner resolves the market, winners split the whole pot pro rata to their stake.
/// The implied YES price is yesPool / (yesPool + noPool).
///
/// Resolution uses the first print only. The market's `rules` string holds the exact
/// contract language. It follows Kalshi's terms: the value first published by the
/// source agency at the scheduled release decides the market, and later revisions
/// are ignored.
///
/// Hedera note: inside the EVM, msg.value and balances are in tinybars (1e-8 HBAR).
/// The JSON-RPC relay converts 18-decimal weibar amounts to tinybars. Every amount in
/// this contract is in tinybars.
contract ParimutuelMarket {
    enum Outcome {
        Unresolved,
        Yes,
        No,
        Void
    }

    struct Market {
        string question;
        string rules;
        /// No buys at or after this time (unix seconds).
        uint64 closeTime;
        Outcome outcome;
        uint256 yesPool;
        uint256 noPool;
    }

    uint256 public constant PRICE_SCALE = 1e18;

    address public owner;
    uint256 public marketCount;

    mapping(uint256 => Market) private markets;
    mapping(uint256 => mapping(address => uint256)) public yesStake;
    mapping(uint256 => mapping(address => uint256)) public noStake;
    mapping(uint256 => mapping(address => bool)) public redeemed;

    bool private locked;

    event MarketCreated(uint256 indexed marketId, string question, uint64 closeTime);
    event Bought(uint256 indexed marketId, address indexed buyer, bool yes, uint256 amount, uint256 yesPool, uint256 noPool);
    event Resolved(uint256 indexed marketId, Outcome outcome);
    event Redeemed(uint256 indexed marketId, address indexed account, uint256 payout);
    event OwnerChanged(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error UnknownMarket();
    error MarketClosed();
    error ZeroAmount();
    error AlreadyResolved();
    error NotResolved();
    error TooEarly();
    error BadOutcome();
    error NothingToRedeem();
    error AlreadyRedeemed();
    error TransferFailed();
    error Reentrancy();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    constructor() {
        owner = msg.sender;
        emit OwnerChanged(address(0), msg.sender);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        emit OwnerChanged(owner, newOwner);
        owner = newOwner;
    }

    function createMarket(string calldata question, string calldata rules, uint64 closeTime)
        external
        onlyOwner
        returns (uint256 marketId)
    {
        if (closeTime <= block.timestamp) revert MarketClosed();
        marketId = ++marketCount;
        Market storage m = markets[marketId];
        m.question = question;
        m.rules = rules;
        m.closeTime = closeTime;
        emit MarketCreated(marketId, question, closeTime);
    }

    /// @notice Add msg.value to the YES pool (yes = true) or the NO pool.
    function buy(uint256 marketId, bool yes) external payable {
        Market storage m = _market(marketId);
        if (block.timestamp >= m.closeTime || m.outcome != Outcome.Unresolved) revert MarketClosed();
        if (msg.value == 0) revert ZeroAmount();
        if (yes) {
            m.yesPool += msg.value;
            yesStake[marketId][msg.sender] += msg.value;
        } else {
            m.noPool += msg.value;
            noStake[marketId][msg.sender] += msg.value;
        }
        emit Bought(marketId, msg.sender, yes, msg.value, m.yesPool, m.noPool);
    }

    /// @notice Owner sets the outcome after the close. Void refunds every stake.
    /// A side with an empty winning pool resolves as Void, so the pot is never stuck.
    function resolve(uint256 marketId, Outcome outcome) external onlyOwner {
        Market storage m = _market(marketId);
        if (m.outcome != Outcome.Unresolved) revert AlreadyResolved();
        if (block.timestamp < m.closeTime) revert TooEarly();
        if (outcome == Outcome.Unresolved) revert BadOutcome();
        if ((outcome == Outcome.Yes && m.yesPool == 0) || (outcome == Outcome.No && m.noPool == 0)) {
            outcome = Outcome.Void;
        }
        m.outcome = outcome;
        emit Resolved(marketId, outcome);
    }

    function redeem(uint256 marketId) external nonReentrant returns (uint256 payout) {
        Market storage m = _market(marketId);
        if (m.outcome == Outcome.Unresolved) revert NotResolved();
        if (redeemed[marketId][msg.sender]) revert AlreadyRedeemed();
        payout = payoutOf(marketId, msg.sender);
        if (payout == 0) revert NothingToRedeem();
        redeemed[marketId][msg.sender] = true;
        (bool ok,) = payable(msg.sender).call{value: payout}("");
        if (!ok) revert TransferFailed();
        emit Redeemed(marketId, msg.sender, payout);
    }

    /// @notice What `account` would receive from redeem, ignoring whether it already redeemed.
    function payoutOf(uint256 marketId, address account) public view returns (uint256) {
        Market storage m = _market(marketId);
        uint256 ys = yesStake[marketId][account];
        uint256 ns = noStake[marketId][account];
        if (m.outcome == Outcome.Void) return ys + ns;
        uint256 pot = m.yesPool + m.noPool;
        if (m.outcome == Outcome.Yes) return ys == 0 ? 0 : (ys * pot) / m.yesPool;
        if (m.outcome == Outcome.No) return ns == 0 ? 0 : (ns * pot) / m.noPool;
        return 0;
    }

    /// @notice Implied YES probability, scaled by 1e18. Empty pools read as 0.5.
    function impliedYesPrice(uint256 marketId) public view returns (uint256) {
        Market storage m = _market(marketId);
        uint256 pot = m.yesPool + m.noPool;
        if (pot == 0) return PRICE_SCALE / 2;
        return (m.yesPool * PRICE_SCALE) / pot;
    }

    function getMarket(uint256 marketId)
        external
        view
        returns (
            string memory question,
            string memory rules,
            uint64 closeTime,
            Outcome outcome,
            uint256 yesPool,
            uint256 noPool,
            uint256 yesPrice
        )
    {
        Market storage m = _market(marketId);
        return (m.question, m.rules, m.closeTime, m.outcome, m.yesPool, m.noPool, impliedYesPrice(marketId));
    }

    function _market(uint256 marketId) private view returns (Market storage m) {
        if (marketId == 0 || marketId > marketCount) revert UnknownMarket();
        m = markets[marketId];
    }
}

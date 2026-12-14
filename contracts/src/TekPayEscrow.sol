// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Minimal {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title TekPayEscrow
/// @notice Unified ME ID-verified consumer payments, merchant checkout escrow,
///         Sybil-proof 1-per-ME-ID promos, all-or-nothing split-bill escrow,
///         capped recurring subscriptions, and on-chain guardrailed AI agent
///         payments on Meta Earth Network (chainId: 400).
contract TekPayEscrow {
    // -------------------------------------------------------------------------
    // Reentrancy Guard & Admin
    // -------------------------------------------------------------------------
    uint256 private _locked = 1;
    address public owner;
    address public feeCollector;
    uint16 public feeBps = 25; // 0.25% protocol settlement fee (max 2.00%)

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    // -------------------------------------------------------------------------
    // Errors
    // -------------------------------------------------------------------------
    error Reentrancy();
    error OnlyOwner();
    error ZeroAddress();
    error ZeroAmount();
    error InvalidValue();
    error InvalidFeeBps();
    error TransferFailed();
    error AlreadyExists();
    error NotFound();
    error InvalidState();
    error Unauthorized();
    error NotExpired();
    error Expired();
    error PromoInactive();
    error PromoExhausted();
    error PromoAlreadyClaimed();
    error InvalidMeId();
    error SplitLengthMismatch();
    error SplitShareMismatch();
    error AlreadyContributed();
    error NotParticipant();
    error SubscriptionInactive();
    error ChargeTooEarly(uint256 nextChargeAt);
    error ExceedsSubscriptionCap(uint256 requested, uint256 cap);
    error AgentPolicyInactive();
    error ExceedsPerTxCap(uint256 requested, uint256 maxPerTx);
    error ExceedsDailyCap(uint256 projected, uint256 dailyCap);
    error RecipientNotVerifiedMeId(address recipient);
    error InsufficientReserve(uint256 available, uint256 required);

    // -------------------------------------------------------------------------
    // 1. ME ID Payee & Merchant Registry
    // -------------------------------------------------------------------------
    struct PayeeProfile {
        address wallet;
        string meAddress; // ME Hub Cosmos bech32 address (e.g. me1...)
        bytes32 meIdHash; // keccak256(normalized ME ID / DID)
        string displayName;
        bool verified;
        uint32 settledCount;
        uint32 disputeCount;
        uint256 totalVolume;
    }

    mapping(address => PayeeProfile) public payees;
    mapping(bytes32 => address) public walletByMeIdHash;

    event PayeeRegistered(address indexed wallet, bytes32 indexed meIdHash, string meAddress, string displayName, bool verified);
    event PayeeVerificationUpdated(address indexed wallet, bool verified);

    // -------------------------------------------------------------------------
    // 2. Escrowed Merchant Orders & Bank Cashout Locks
    // -------------------------------------------------------------------------
    enum OrderStatus {
        None,
        Locked,
        Released,
        Refunded
    }

    struct EscrowOrder {
        bytes32 orderId;
        address payer;
        address payee;
        address token; // address(0) = native MEC, otherwise ERC-20 (e.g. tUSDT)
        uint256 grossAmount;
        uint256 netAmount; // after optional 1-per-ME-ID promo discount
        uint64 expiresAt;
        bytes32 promoId;
        bytes32 receiptRef; // off-chain invoice / NUBAN cashout ref digest
        OrderStatus status;
    }

    mapping(bytes32 => EscrowOrder) public orders;

    event OrderLocked(
        bytes32 indexed orderId,
        address indexed payer,
        address indexed payee,
        address token,
        uint256 netAmount,
        uint64 expiresAt,
        bytes32 promoId,
        bytes32 receiptRef
    );
    event OrderReleased(bytes32 indexed orderId, address indexed payee, uint256 payeeAmount, uint256 feeAmount);
    event OrderRefunded(bytes32 indexed orderId, address indexed payer, uint256 amount);

    // -------------------------------------------------------------------------
    // 3. Sybil-Proof 1-Per-ME-ID Merchant Promos
    // -------------------------------------------------------------------------
    struct PromoCampaign {
        bytes32 promoId;
        address merchant;
        uint16 discountBps; // e.g. 1500 = 15% off
        uint32 maxClaims;
        uint32 claimedCount;
        bool active;
    }

    mapping(bytes32 => PromoCampaign) public promos;
    mapping(bytes32 => mapping(bytes32 => bool)) public promoClaimedByMeId;

    event PromoCreated(bytes32 indexed promoId, address indexed merchant, uint16 discountBps, uint32 maxClaims);
    event PromoClaimed(bytes32 indexed promoId, bytes32 indexed payerMeIdHash, address indexed payer, bytes32 orderId);

    // -------------------------------------------------------------------------
    // 4. All-or-Nothing Group Split-Bill Escrow
    // -------------------------------------------------------------------------
    enum SplitStatus {
        None,
        Open,
        Settled,
        Refunded
    }

    struct SplitBill {
        bytes32 splitId;
        address creator;
        address merchant;
        address token;
        uint256 totalAmount;
        uint256 fundedAmount;
        uint64 expiresAt;
        SplitStatus status;
        address[] participants;
    }

    mapping(bytes32 => SplitBill) private _splits;
    mapping(bytes32 => mapping(address => uint256)) public splitShareOf;
    mapping(bytes32 => mapping(address => bool)) public splitPaidBy;

    event SplitBillCreated(bytes32 indexed splitId, address indexed merchant, address token, uint256 totalAmount, uint256 participantCount, uint64 expiresAt);
    event SplitContributed(bytes32 indexed splitId, address indexed participant, uint256 amount, uint256 fundedAmount);
    event SplitBillSettled(bytes32 indexed splitId, address indexed merchant, uint256 merchantAmount, uint256 feeAmount);
    event SplitBillRefunded(bytes32 indexed splitId, uint256 refundedParticipants);

    // -------------------------------------------------------------------------
    // 5. Capped Recurring Subscriptions & Pay-Later Schedules
    // -------------------------------------------------------------------------
    struct SubscriptionPlan {
        bytes32 planId;
        address merchant;
        address token;
        uint256 amountPerPeriod;
        uint64 periodSeconds;
        bool active;
    }

    struct UserSubscription {
        bytes32 subId;
        bytes32 planId;
        address subscriber;
        uint256 maxPerPeriod;
        uint256 prepaidBalance; // used when plan.token == address(0) (native MEC)
        uint64 nextChargeAt;
        uint32 chargeCount;
        bool active;
    }

    mapping(bytes32 => SubscriptionPlan) public plans;
    mapping(bytes32 => UserSubscription) public subscriptions;

    event PlanCreated(bytes32 indexed planId, address indexed merchant, address token, uint256 amountPerPeriod, uint64 periodSeconds);
    event Subscribed(bytes32 indexed subId, bytes32 indexed planId, address indexed subscriber, uint256 maxPerPeriod, uint256 prepaidBalance);
    event SubscriptionCharged(bytes32 indexed subId, address indexed merchant, uint256 amount, uint256 feeAmount, uint64 nextChargeAt);
    event SubscriptionCancelled(bytes32 indexed subId, address indexed subscriber, uint256 refundedPrepaid);

    // -------------------------------------------------------------------------
    // 6. On-Chain AI Agent Spend Policy & Provenance Receipts
    // -------------------------------------------------------------------------
    struct AgentPolicy {
        address agent;
        uint256 maxPerTx;
        uint256 dailyCap;
        uint256 spentInWindow;
        uint64 windowStart;
        bool requireVerifiedMeId;
        bool active;
    }

    // user => token => AgentPolicy (token == address(0) for native MEC)
    mapping(address => mapping(address => AgentPolicy)) public agentPolicies;
    // user => prepaid native MEC reserve for agentPay
    mapping(address => uint256) public agentMecReserve;

    event AgentPolicyUpdated(address indexed user, address indexed token, address indexed agent, uint256 maxPerTx, uint256 dailyCap, bool requireVerifiedMeId, bool active);
    event AgentReserveDeposited(address indexed user, uint256 amount, uint256 newBalance);
    event AgentReserveWithdrawn(address indexed user, uint256 amount, uint256 newBalance);
    event AgentPaymentReceipt(
        address indexed user,
        address indexed agent,
        address indexed recipient,
        bytes32 recipientMeIdHash,
        address token,
        uint256 amount,
        uint256 feeAmount,
        bytes32 invoiceHash,
        uint64 timestamp
    );

    // -------------------------------------------------------------------------
    // Constructor & Admin
    // -------------------------------------------------------------------------
    constructor(address _feeCollector) {
        if (_feeCollector == address(0)) revert ZeroAddress();
        owner = msg.sender;
        feeCollector = _feeCollector;
    }

    function setFeeConfig(address _feeCollector, uint16 _feeBps) external onlyOwner {
        if (_feeCollector == address(0)) revert ZeroAddress();
        if (_feeBps > 200) revert InvalidFeeBps();
        feeCollector = _feeCollector;
        feeBps = _feeBps;
    }

    // -------------------------------------------------------------------------
    // 1. ME ID Registry Functions
    // -------------------------------------------------------------------------
    function registerPayee(string calldata meAddress, bytes32 meIdHash, string calldata displayName) external {
        if (meIdHash == bytes32(0)) revert InvalidMeId();
        payees[msg.sender] = PayeeProfile({
            wallet: msg.sender,
            meAddress: meAddress,
            meIdHash: meIdHash,
            displayName: displayName,
            verified: false,
            settledCount: payees[msg.sender].settledCount,
            disputeCount: payees[msg.sender].disputeCount,
            totalVolume: payees[msg.sender].totalVolume
        });
        walletByMeIdHash[meIdHash] = msg.sender;
        emit PayeeRegistered(msg.sender, meIdHash, meAddress, displayName, false);
    }

    /// @notice Owner/attestor registers or verifies a ME ID-backed merchant/payee.
    function registerVerifiedPayee(
        address wallet,
        string calldata meAddress,
        bytes32 meIdHash,
        string calldata displayName,
        bool verified
    ) external onlyOwner {
        if (wallet == address(0)) revert ZeroAddress();
        if (meIdHash == bytes32(0)) revert InvalidMeId();
        PayeeProfile storage existing = payees[wallet];
        payees[wallet] = PayeeProfile({
            wallet: wallet,
            meAddress: meAddress,
            meIdHash: meIdHash,
            displayName: displayName,
            verified: verified,
            settledCount: existing.settledCount,
            disputeCount: existing.disputeCount,
            totalVolume: existing.totalVolume
        });
        walletByMeIdHash[meIdHash] = wallet;
        emit PayeeRegistered(wallet, meIdHash, meAddress, displayName, verified);
    }

    function setPayeeVerified(address wallet, bool verified) external onlyOwner {
        if (payees[wallet].wallet == address(0)) revert NotFound();
        payees[wallet].verified = verified;
        emit PayeeVerificationUpdated(wallet, verified);
    }

    // -------------------------------------------------------------------------
    // 2 & 3. Promos & Escrowed Orders
    // -------------------------------------------------------------------------
    function createPromo(bytes32 promoId, uint16 discountBps, uint32 maxClaims) external {
        if (promos[promoId].merchant != address(0)) revert AlreadyExists();
        if (discountBps == 0 || discountBps > 5000 || maxClaims == 0) revert InvalidValue();
        promos[promoId] = PromoCampaign({
            promoId: promoId,
            merchant: msg.sender,
            discountBps: discountBps,
            maxClaims: maxClaims,
            claimedCount: 0,
            active: true
        });
        emit PromoCreated(promoId, msg.sender, discountBps, maxClaims);
    }

    function setPromoActive(bytes32 promoId, bool active) external {
        PromoCampaign storage p = promos[promoId];
        if (p.merchant == address(0)) revert NotFound();
        if (p.merchant != msg.sender && msg.sender != owner) revert Unauthorized();
        p.active = active;
    }

    /// @notice Lock funds in escrow for a merchant checkout or local-bank cashout.
    ///         If promoId != 0, enforces strict 1-claim-per-ME-ID on-chain.
    function lockEscrow(
        bytes32 orderId,
        address payee,
        address token,
        uint256 grossAmount,
        uint64 expiresAt,
        bytes32 promoId,
        bytes32 payerMeIdHash,
        bytes32 receiptRef
    ) external payable nonReentrant {
        if (orders[orderId].status != OrderStatus.None) revert AlreadyExists();
        if (payee == address(0)) revert ZeroAddress();
        if (grossAmount == 0) revert ZeroAmount();
        if (expiresAt <= block.timestamp) revert Expired();

        uint256 netAmount = grossAmount;
        if (promoId != bytes32(0)) {
            PromoCampaign storage promo = promos[promoId];
            if (!promo.active) revert PromoInactive();
            if (promo.merchant != payee) revert Unauthorized();
            if (promo.claimedCount >= promo.maxClaims) revert PromoExhausted();
            if (payerMeIdHash == bytes32(0)) revert InvalidMeId();
            if (promoClaimedByMeId[promoId][payerMeIdHash]) revert PromoAlreadyClaimed();

            promoClaimedByMeId[promoId][payerMeIdHash] = true;
            promo.claimedCount += 1;
            uint256 discount = (grossAmount * promo.discountBps) / 10_000;
            netAmount = grossAmount - discount;
            emit PromoClaimed(promoId, payerMeIdHash, msg.sender, orderId);
        }

        _pullFunds(token, msg.sender, netAmount);

        orders[orderId] = EscrowOrder({
            orderId: orderId,
            payer: msg.sender,
            payee: payee,
            token: token,
            grossAmount: grossAmount,
            netAmount: netAmount,
            expiresAt: expiresAt,
            promoId: promoId,
            receiptRef: receiptRef,
            status: OrderStatus.Locked
        });

        emit OrderLocked(orderId, msg.sender, payee, token, netAmount, expiresAt, promoId, receiptRef);
    }

    /// @notice Release locked escrow funds to the payee (callable by payer or protocol relayer/owner).
    function confirmRelease(bytes32 orderId) external nonReentrant {
        EscrowOrder storage o = orders[orderId];
        if (o.status != OrderStatus.Locked) revert InvalidState();
        if (msg.sender != o.payer && msg.sender != owner) revert Unauthorized();

        o.status = OrderStatus.Released;
        (uint256 payout, uint256 fee) = _settleWithFee(o.token, o.payee, o.netAmount);
        _recordPayeeVolume(o.payee, o.netAmount);

        emit OrderReleased(orderId, o.payee, payout, fee);
    }

    /// @notice Permissionless refund back to payer after expiry, or early refund by payee.
    function refundExpired(bytes32 orderId) external nonReentrant {
        EscrowOrder storage o = orders[orderId];
        if (o.status != OrderStatus.Locked) revert InvalidState();
        if (msg.sender != o.payee && block.timestamp < o.expiresAt) revert NotExpired();

        o.status = OrderStatus.Refunded;
        _pushFunds(o.token, o.payer, o.netAmount);
        emit OrderRefunded(orderId, o.payer, o.netAmount);
    }

    // -------------------------------------------------------------------------
    // 4. All-or-Nothing Split-Bill Escrow
    // -------------------------------------------------------------------------
    function createSplitBill(
        bytes32 splitId,
        address merchant,
        address token,
        address[] calldata participants,
        uint256[] calldata shares,
        uint64 expiresAt
    ) external {
        if (_splits[splitId].status != SplitStatus.None) revert AlreadyExists();
        if (merchant == address(0)) revert ZeroAddress();
        if (participants.length == 0 || participants.length != shares.length) revert SplitLengthMismatch();
        if (expiresAt <= block.timestamp) revert Expired();

        uint256 total = 0;
        for (uint256 i = 0; i < participants.length; i++) {
            address p = participants[i];
            uint256 s = shares[i];
            if (p == address(0)) revert ZeroAddress();
            if (s == 0) revert ZeroAmount();
            if (splitShareOf[splitId][p] != 0) revert AlreadyExists();
            splitShareOf[splitId][p] = s;
            total += s;
        }

        SplitBill storage sb = _splits[splitId];
        sb.splitId = splitId;
        sb.creator = msg.sender;
        sb.merchant = merchant;
        sb.token = token;
        sb.totalAmount = total;
        sb.fundedAmount = 0;
        sb.expiresAt = expiresAt;
        sb.status = SplitStatus.Open;
        for (uint256 i = 0; i < participants.length; i++) {
            sb.participants.push(participants[i]);
        }

        emit SplitBillCreated(splitId, merchant, token, total, participants.length, expiresAt);
    }

    function contributeSplit(bytes32 splitId) external payable nonReentrant {
        SplitBill storage sb = _splits[splitId];
        if (sb.status != SplitStatus.Open) revert InvalidState();
        if (block.timestamp > sb.expiresAt) revert Expired();

        uint256 share = splitShareOf[splitId][msg.sender];
        if (share == 0) revert NotParticipant();
        if (splitPaidBy[splitId][msg.sender]) revert AlreadyContributed();

        _pullFunds(sb.token, msg.sender, share);
        splitPaidBy[splitId][msg.sender] = true;
        sb.fundedAmount += share;

        emit SplitContributed(splitId, msg.sender, share, sb.fundedAmount);

        if (sb.fundedAmount == sb.totalAmount) {
            sb.status = SplitStatus.Settled;
            (uint256 payout, uint256 fee) = _settleWithFee(sb.token, sb.merchant, sb.totalAmount);
            _recordPayeeVolume(sb.merchant, sb.totalAmount);
            emit SplitBillSettled(splitId, sb.merchant, payout, fee);
        }
    }

    function refundSplit(bytes32 splitId) external nonReentrant {
        SplitBill storage sb = _splits[splitId];
        if (sb.status != SplitStatus.Open) revert InvalidState();
        if (msg.sender != sb.merchant && block.timestamp < sb.expiresAt) revert NotExpired();

        sb.status = SplitStatus.Refunded;
        uint256 refundedCount = 0;
        uint256 len = sb.participants.length;
        for (uint256 i = 0; i < len; i++) {
            address p = sb.participants[i];
            if (splitPaidBy[splitId][p]) {
                splitPaidBy[splitId][p] = false;
                _pushFunds(sb.token, p, splitShareOf[splitId][p]);
                refundedCount += 1;
            }
        }
        emit SplitBillRefunded(splitId, refundedCount);
    }

    function getSplitBill(bytes32 splitId)
        external
        view
        returns (
            address creator,
            address merchant,
            address token,
            uint256 totalAmount,
            uint256 fundedAmount,
            uint64 expiresAt,
            SplitStatus status,
            address[] memory participants
        )
    {
        SplitBill storage sb = _splits[splitId];
        return (sb.creator, sb.merchant, sb.token, sb.totalAmount, sb.fundedAmount, sb.expiresAt, sb.status, sb.participants);
    }

    // -------------------------------------------------------------------------
    // 5. Capped Recurring Subscriptions & Pay-Later
    // -------------------------------------------------------------------------
    function createPlan(bytes32 planId, address token, uint256 amountPerPeriod, uint64 periodSeconds) external {
        if (plans[planId].merchant != address(0)) revert AlreadyExists();
        if (amountPerPeriod == 0 || periodSeconds < 60) revert InvalidValue();
        plans[planId] = SubscriptionPlan({
            planId: planId,
            merchant: msg.sender,
            token: token,
            amountPerPeriod: amountPerPeriod,
            periodSeconds: periodSeconds,
            active: true
        });
        emit PlanCreated(planId, msg.sender, token, amountPerPeriod, periodSeconds);
    }

    /// @notice Subscribe with a strict per-period cap. For native MEC plans (token == 0),
    ///         pass initial prepaid MEC in msg.value; for ERC-20 plans, approve this contract.
    function subscribe(bytes32 subId, bytes32 planId, uint256 maxPerPeriod, uint64 firstChargeDelay) external payable nonReentrant {
        SubscriptionPlan storage plan = plans[planId];
        if (!plan.active) revert NotFound();
        if (subscriptions[subId].subscriber != address(0)) revert AlreadyExists();
        if (maxPerPeriod < plan.amountPerPeriod) revert ExceedsSubscriptionCap(plan.amountPerPeriod, maxPerPeriod);

        if (plan.token != address(0) && msg.value != 0) revert InvalidValue();
        uint64 nextAt = uint64(block.timestamp) + firstChargeDelay;

        subscriptions[subId] = UserSubscription({
            subId: subId,
            planId: planId,
            subscriber: msg.sender,
            maxPerPeriod: maxPerPeriod,
            prepaidBalance: msg.value,
            nextChargeAt: nextAt,
            chargeCount: 0,
            active: true
        });

        emit Subscribed(subId, planId, msg.sender, maxPerPeriod, msg.value);
    }

    function topUpSubscription(bytes32 subId) external payable {
        UserSubscription storage sub = subscriptions[subId];
        if (!sub.active) revert SubscriptionInactive();
        if (plans[sub.planId].token != address(0) || msg.value == 0) revert InvalidValue();
        sub.prepaidBalance += msg.value;
    }

    function chargeSubscription(bytes32 subId, uint256 amount) external nonReentrant {
        UserSubscription storage sub = subscriptions[subId];
        if (!sub.active) revert SubscriptionInactive();
        SubscriptionPlan storage plan = plans[sub.planId];
        if (msg.sender != plan.merchant && msg.sender != sub.subscriber && msg.sender != owner) revert Unauthorized();
        if (block.timestamp < sub.nextChargeAt) revert ChargeTooEarly(sub.nextChargeAt);
        if (amount == 0) revert ZeroAmount();
        if (amount > sub.maxPerPeriod) revert ExceedsSubscriptionCap(amount, sub.maxPerPeriod);

        if (plan.token == address(0)) {
            if (sub.prepaidBalance < amount) revert InsufficientReserve(sub.prepaidBalance, amount);
            sub.prepaidBalance -= amount;
        } else {
            _pullFunds(plan.token, sub.subscriber, amount);
        }

        sub.nextChargeAt = uint64(block.timestamp) + plan.periodSeconds;
        sub.chargeCount += 1;

        (uint256 payout, uint256 fee) = _settleWithFee(plan.token, plan.merchant, amount);
        _recordPayeeVolume(plan.merchant, amount);
        emit SubscriptionCharged(subId, plan.merchant, payout, fee, sub.nextChargeAt);
    }

    function cancelSubscription(bytes32 subId) external nonReentrant {
        UserSubscription storage sub = subscriptions[subId];
        if (!sub.active) revert SubscriptionInactive();
        if (msg.sender != sub.subscriber && msg.sender != owner) revert Unauthorized();

        sub.active = false;
        uint256 refund = sub.prepaidBalance;
        sub.prepaidBalance = 0;
        if (refund > 0) {
            _pushFunds(address(0), sub.subscriber, refund);
        }
        emit SubscriptionCancelled(subId, sub.subscriber, refund);
    }

    // -------------------------------------------------------------------------
    // 6. On-Chain AI Agent Spend Policy & Provenance Receipts
    // -------------------------------------------------------------------------
    function setAgentPolicy(
        address token,
        address agent,
        uint256 maxPerTx,
        uint256 dailyCap,
        bool requireVerifiedMeId,
        bool active
    ) external {
        if (agent == address(0)) revert ZeroAddress();
        if (active && (maxPerTx == 0 || dailyCap < maxPerTx)) revert InvalidValue();

        AgentPolicy storage prev = agentPolicies[msg.sender][token];
        agentPolicies[msg.sender][token] = AgentPolicy({
            agent: agent,
            maxPerTx: maxPerTx,
            dailyCap: dailyCap,
            spentInWindow: prev.spentInWindow,
            windowStart: prev.windowStart == 0 ? uint64(block.timestamp) : prev.windowStart,
            requireVerifiedMeId: requireVerifiedMeId,
            active: active
        });

        emit AgentPolicyUpdated(msg.sender, token, agent, maxPerTx, dailyCap, requireVerifiedMeId, active);
    }

    function depositAgentReserve() external payable {
        if (msg.value == 0) revert ZeroAmount();
        agentMecReserve[msg.sender] += msg.value;
        emit AgentReserveDeposited(msg.sender, msg.value, agentMecReserve[msg.sender]);
    }

    function withdrawAgentReserve(uint256 amount) external nonReentrant {
        uint256 bal = agentMecReserve[msg.sender];
        if (amount == 0 || amount > bal) revert InsufficientReserve(bal, amount);
        agentMecReserve[msg.sender] = bal - amount;
        _pushFunds(address(0), msg.sender, amount);
        emit AgentReserveWithdrawn(msg.sender, amount, agentMecReserve[msg.sender]);
    }

    /// @notice Execute a policy-bound autonomous/assisted AI payment on-chain.
    ///         Enforces per-tx cap, rolling 24h daily cap, and verified ME ID payee rule.
    function agentPay(
        address user,
        address recipient,
        address token,
        uint256 amount,
        bytes32 invoiceHash
    ) external nonReentrant {
        AgentPolicy storage pol = agentPolicies[user][token];
        if (!pol.active) revert AgentPolicyInactive();
        if (msg.sender != pol.agent && msg.sender != user) revert Unauthorized();
        if (recipient == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (amount > pol.maxPerTx) revert ExceedsPerTxCap(amount, pol.maxPerTx);

        if (block.timestamp >= uint256(pol.windowStart) + 1 days) {
            pol.windowStart = uint64(block.timestamp);
            pol.spentInWindow = 0;
        }
        uint256 projected = pol.spentInWindow + amount;
        if (projected > pol.dailyCap) revert ExceedsDailyCap(projected, pol.dailyCap);

        PayeeProfile storage prof = payees[recipient];
        if (pol.requireVerifiedMeId && !prof.verified) {
            revert RecipientNotVerifiedMeId(recipient);
        }

        pol.spentInWindow = projected;

        if (token == address(0)) {
            uint256 bal = agentMecReserve[user];
            if (bal < amount) revert InsufficientReserve(bal, amount);
            agentMecReserve[user] = bal - amount;
        } else {
            _pullFunds(token, user, amount);
        }

        (uint256 payout, uint256 fee) = _settleWithFee(token, recipient, amount);
        _recordPayeeVolume(recipient, amount);

        emit AgentPaymentReceipt(
            user,
            msg.sender,
            recipient,
            prof.meIdHash,
            token,
            payout,
            fee,
            invoiceHash,
            uint64(block.timestamp)
        );
    }

    // -------------------------------------------------------------------------
    // Internal Fund Helpers
    // -------------------------------------------------------------------------
    function _pullFunds(address token, address from, uint256 amount) internal {
        if (token == address(0)) {
            if (msg.value != amount) revert InvalidValue();
        } else {
            if (msg.value != 0) revert InvalidValue();
            bool ok = IERC20Minimal(token).transferFrom(from, address(this), amount);
            if (!ok) revert TransferFailed();
        }
    }

    function _pushFunds(address token, address to, uint256 amount) internal {
        if (amount == 0) return;
        if (token == address(0)) {
            (bool ok,) = payable(to).call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            bool ok = IERC20Minimal(token).transfer(to, amount);
            if (!ok) revert TransferFailed();
        }
    }

    function _settleWithFee(address token, address recipient, uint256 amount) internal returns (uint256 payout, uint256 fee) {
        fee = (amount * feeBps) / 10_000;
        payout = amount - fee;
        _pushFunds(token, recipient, payout);
        if (fee > 0) {
            _pushFunds(token, feeCollector, fee);
        }
    }

    function _recordPayeeVolume(address payee, uint256 amount) internal {
        PayeeProfile storage prof = payees[payee];
        if (prof.wallet != address(0)) {
            prof.settledCount += 1;
            prof.totalVolume += amount;
        }
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TekPayUSD} from "../src/TekPayUSD.sol";
import {TekPayEscrow} from "../src/TekPayEscrow.sol";

interface Vm {
    function prank(address) external;
    function startPrank(address) external;
    function stopPrank() external;
    function deal(address, uint256) external;
    function warp(uint256) external;
    function expectRevert(bytes4) external;
    function expectRevert(bytes calldata) external;
}

/// @title TekPayEscrowTest
/// @notice Comprehensive functional + adversarial Foundry test suite covering
///         all 6 TekPay protocol modules with zero external test dependencies.
contract TekPayEscrowTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    TekPayUSD usd;
    TekPayEscrow escrow;

    address feeCollector = address(0xFEE1);
    address merchant = address(0x1001);
    address alice = address(0x2001);
    address bob = address(0x2002);
    address botWallet = address(0x2003);
    address aiAgent = address(0x3001);
    address rogueAttacker = address(0xBAD1);

    bytes32 constant ALICE_MEID = keccak256("MEID:ALICE:001");
    bytes32 constant MERCHANT_MEID = keccak256("MEID:MERCHANT:001");
    bytes32 constant PROMO_15 = keccak256("HARBOR-15-OFF");

    function setUp() public {
        vm.warp(1_765_000_000);
        usd = new TekPayUSD();
        escrow = new TekPayEscrow(feeCollector);

        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(botWallet, 100 ether);

        usd.mint(alice, 10_000 * 1e6);
        usd.mint(bob, 10_000 * 1e6);

        escrow.registerVerifiedPayee(merchant, "me1merchant0001", MERCHANT_MEID, "Kola Store", true);
        vm.prank(merchant);
        escrow.createPromo(PROMO_15, 1500, 100);
    }

    // -------------------------------------------------------------------------
    // 1. Escrowed Order + Sybil-Proof 1-Per-ME-ID Promo
    // -------------------------------------------------------------------------
    function test_EscrowOrderWithOnePerMeIdPromoAndSybilBlock() public {
        bytes32 order1 = keccak256("order-1");
        uint256 gross = 10 ether;
        uint256 expectedNet = 8.5 ether; // 15% off

        uint256 merchantBefore = merchant.balance;
        uint256 feeBefore = feeCollector.balance;

        vm.prank(alice);
        escrow.lockEscrow{value: expectedNet}(
            order1,
            merchant,
            address(0),
            gross,
            uint64(block.timestamp + 1 hours),
            PROMO_15,
            ALICE_MEID,
            keccak256("receipt-1")
        );

        // Release escrow -> merchant receives net minus 0.25% fee
        vm.prank(alice);
        escrow.confirmRelease(order1);

        uint256 expectedFee = (expectedNet * 25) / 10_000;
        assertEq(merchant.balance - merchantBefore, expectedNet - expectedFee, "merchant payout mismatch");
        assertEq(feeCollector.balance - feeBefore, expectedFee, "fee mismatch");

        // Adversarial Sybil Attack: Bot uses a DIFFERENT wallet (botWallet) with ALICE_MEID -> MUST REVERT!
        bytes32 order2 = keccak256("order-sybil");
        vm.prank(botWallet);
        vm.expectRevert(TekPayEscrow.PromoAlreadyClaimed.selector);
        escrow.lockEscrow{value: expectedNet}(
            order2,
            merchant,
            address(0),
            gross,
            uint64(block.timestamp + 1 hours),
            PROMO_15,
            ALICE_MEID,
            keccak256("receipt-2")
        );
    }

    function test_EscrowOrderExpiredRefund() public {
        bytes32 orderId = keccak256("order-exp");
        uint256 amt = 5 ether;
        uint256 aliceBefore = alice.balance;

        vm.prank(alice);
        escrow.lockEscrow{value: amt}(
            orderId,
            merchant,
            address(0),
            amt,
            uint64(block.timestamp + 30 minutes),
            bytes32(0),
            bytes32(0),
            keccak256("bank-cashout-ref")
        );

        // Cannot refund before expiry
        vm.prank(alice);
        vm.expectRevert(TekPayEscrow.NotExpired.selector);
        escrow.refundExpired(orderId);

        // Warp past expiry -> permissionless refund succeeds
        vm.warp(block.timestamp + 31 minutes);
        escrow.refundExpired(orderId);
        assertEq(alice.balance, aliceBefore, "alice refund mismatch");
    }

    // -------------------------------------------------------------------------
    // 2. All-or-Nothing Split-Bill Escrow (Atomic Settlement + Refund)
    // -------------------------------------------------------------------------
    function test_SplitBillAtomicSettlement() public {
        bytes32 splitId = keccak256("dinner-split");
        address[] memory people = new address[](2);
        uint256[] memory shares = new uint256[](2);
        people[0] = alice;
        people[1] = bob;
        shares[0] = 4 ether;
        shares[1] = 6 ether;

        vm.prank(alice);
        escrow.createSplitBill(splitId, merchant, address(0), people, shares, uint64(block.timestamp + 2 hours));

        uint256 merchantBefore = merchant.balance;

        vm.prank(alice);
        escrow.contributeSplit{value: 4 ether}(splitId);
        assertEq(merchant.balance, merchantBefore, "should not release before 100% funded");

        vm.prank(bob);
        escrow.contributeSplit{value: 6 ether}(splitId);

        uint256 expectedFee = (10 ether * 25) / 10_000;
        assertEq(merchant.balance - merchantBefore, 10 ether - expectedFee, "split settlement mismatch");
    }

    function test_SplitBillPartialExpiryRefundsContributors() public {
        bytes32 splitId = keccak256("trip-split");
        address[] memory people = new address[](2);
        uint256[] memory shares = new uint256[](2);
        people[0] = alice;
        people[1] = bob;
        shares[0] = 3 ether;
        shares[1] = 3 ether;

        vm.prank(alice);
        escrow.createSplitBill(splitId, merchant, address(0), people, shares, uint64(block.timestamp + 1 hours));

        uint256 aliceBefore = alice.balance;
        vm.prank(alice);
        escrow.contributeSplit{value: 3 ether}(splitId);

        vm.warp(block.timestamp + 2 hours);
        escrow.refundSplit(splitId);
        assertEq(alice.balance, aliceBefore, "alice should recover split share");
    }

    // -------------------------------------------------------------------------
    // 3. Capped Recurring Subscriptions & Instant Cancel
    // -------------------------------------------------------------------------
    function test_CappedSubscriptionBlocksOverchargeAndCancelsCleanly() public {
        bytes32 planId = keccak256("pro-plan");
        bytes32 subId = keccak256("alice-sub");

        vm.prank(merchant);
        escrow.createPlan(planId, address(usd), 50 * 1e6, 30 days);

        vm.startPrank(alice);
        usd.approve(address(escrow), 500 * 1e6);
        escrow.subscribe(subId, planId, 60 * 1e6, 0);
        vm.stopPrank();

        // Adversarial overcharge above cap -> MUST REVERT
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TekPayEscrow.ExceedsSubscriptionCap.selector, 75 * 1e6, 60 * 1e6));
        escrow.chargeSubscription(subId, 75 * 1e6);

        // Valid charge succeeds
        uint256 mBefore = usd.balanceOf(merchant);
        vm.prank(merchant);
        escrow.chargeSubscription(subId, 50 * 1e6);
        uint256 fee = (50 * 1e6 * 25) / 10_000;
        assertEq(usd.balanceOf(merchant) - mBefore, 50 * 1e6 - fee, "sub charge mismatch");

        // Second immediate charge within same period -> MUST REVERT
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TekPayEscrow.ChargeTooEarly.selector, block.timestamp + 30 days));
        escrow.chargeSubscription(subId, 50 * 1e6);

        // 1-click cancel revokes immediately
        vm.prank(alice);
        escrow.cancelSubscription(subId);
        vm.warp(block.timestamp + 31 days);
        vm.prank(merchant);
        vm.expectRevert(TekPayEscrow.SubscriptionInactive.selector);
        escrow.chargeSubscription(subId, 50 * 1e6);
    }

    // -------------------------------------------------------------------------
    // 4. Guardrailed AI Agent Spend Policy + Rogue Attack Blocks
    // -------------------------------------------------------------------------
    function test_AiAgentPolicyEnforcesCapsDailyWindowAndVerifiedMeId() public {
        // Alice funds 20 MEC reserve and sets strict policy: 5 MEC/tx, 8 MEC/day, verified ME ID only
        vm.startPrank(alice);
        escrow.depositAgentReserve{value: 20 ether}();
        escrow.setAgentPolicy(address(0), aiAgent, 5 ether, 8 ether, true, true);
        vm.stopPrank();

        // ATTACK 1: Spoofed unverified payee -> MUST REVERT on-chain
        vm.prank(aiAgent);
        vm.expectRevert(abi.encodeWithSelector(TekPayEscrow.RecipientNotVerifiedMeId.selector, rogueAttacker));
        escrow.agentPay(alice, rogueAttacker, address(0), 2 ether, keccak256("fake-inv"));

        // ATTACK 2: Single tx above per-tx cap (6 > 5 MEC) -> MUST REVERT on-chain
        vm.prank(aiAgent);
        vm.expectRevert(abi.encodeWithSelector(TekPayEscrow.ExceedsPerTxCap.selector, 6 ether, 5 ether));
        escrow.agentPay(alice, merchant, address(0), 6 ether, keccak256("big-inv"));

        // LEGIT PAY #1: 5 MEC to verified merchant -> SUCCEEDS
        uint256 mBefore = merchant.balance;
        vm.prank(aiAgent);
        escrow.agentPay(alice, merchant, address(0), 5 ether, keccak256("inv-1"));
        uint256 fee1 = (5 ether * 25) / 10_000;
        assertEq(merchant.balance - mBefore, 5 ether - fee1, "agent leg 1 mismatch");

        // ATTACK 3: Second spend pushes rolling 24h total to 9 > 8 MEC -> MUST REVERT on-chain
        vm.prank(aiAgent);
        vm.expectRevert(abi.encodeWithSelector(TekPayEscrow.ExceedsDailyCap.selector, 9 ether, 8 ether));
        escrow.agentPay(alice, merchant, address(0), 4 ether, keccak256("inv-2"));

        // LEGIT PAY #2: 3 MEC fits remaining 3 MEC daily budget -> SUCCEEDS
        vm.prank(aiAgent);
        escrow.agentPay(alice, merchant, address(0), 3 ether, keccak256("inv-3"));

        // After 24h window rolls over, daily cap resets cleanly!
        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(aiAgent);
        escrow.agentPay(alice, merchant, address(0), 4 ether, keccak256("inv-day2"));
    }

    function test_TestnetUsdFaucetAndCooldown() public {
        vm.prank(botWallet);
        usd.faucet();
        assertEq(usd.balanceOf(botWallet), 1_000 * 1e6, "faucet mint mismatch");

        vm.prank(botWallet);
        vm.expectRevert(abi.encodeWithSelector(TekPayUSD.FaucetCooldownActive.selector, block.timestamp + 1 hours));
        usd.faucet();
    }

    function assertEq(uint256 a, uint256 b, string memory msgStr) internal pure {
        require(a == b, msgStr);
    }
}

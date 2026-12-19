// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TekPayUSD} from "../src/TekPayUSD.sol";
import {TekPayEscrow} from "../src/TekPayEscrow.sol";

interface VmEdge {
    function prank(address) external;
    function startPrank(address) external;
    function stopPrank() external;
    function deal(address, uint256) external;
    function warp(uint256) external;
    function expectRevert(bytes4) external;
    function expectRevert(bytes calldata) external;
}

/// @title TekPayEdgeCasesTest
/// @notice Isolated Foundry fuzz, boundary-condition, and adversarial revert suite
///         for TekPayEscrow.sol and TekPayUSD.sol with zero external dependencies.
contract TekPayEdgeCasesTest {
    VmEdge constant vm = VmEdge(address(uint160(uint256(keccak256("hevm cheat code")))));

    TekPayUSD usd;
    TekPayEscrow escrow;

    address feeCollector = address(0xFEE2);
    address merchant = address(0x1101);
    address unverifiedVendor = address(0x1102);
    address alice = address(0x2101);
    address bob = address(0x2102);
    address charlie = address(0x2103);
    address outsider = address(0xBAD2);
    address aiAgent = address(0x3101);

    bytes32 constant MERCHANT_MEID = keccak256("MEID:EDGE:MERCHANT:001");
    bytes32 constant ALICE_MEID = keccak256("MEID:EDGE:ALICE:001");
    bytes32 constant BOB_MEID = keccak256("MEID:EDGE:BOB:001");

    function setUp() public {
        vm.warp(1_765_100_000);
        usd = new TekPayUSD();
        escrow = new TekPayEscrow(feeCollector);

        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(charlie, 100 ether);
        vm.deal(outsider, 100 ether);

        usd.mint(alice, 10_000 * 1e6);
        usd.mint(bob, 10_000 * 1e6);

        escrow.registerVerifiedPayee(merchant, "me1edgemerchant01", MERCHANT_MEID, "Edge Merchant", true);
    }

    // -------------------------------------------------------------------------
    // 1. Protocol Fee Math (Fuzz)
    // -------------------------------------------------------------------------
    function testFuzz_ProtocolFeeMathNoRoundingDust(uint256 rawAmount, uint16 rawFeeBps) public {
        uint256 netAmount = (rawAmount % 1_000 ether) + 1;
        uint16 feeBps = uint16(rawFeeBps % 201); // valid range: 0..200

        escrow.setFeeConfig(feeCollector, feeBps);

        bytes32 orderId = keccak256(abi.encodePacked("fuzz-order", netAmount, feeBps));
        vm.deal(alice, netAmount);

        uint256 merchantBefore = merchant.balance;
        uint256 feeBefore = feeCollector.balance;

        vm.prank(alice);
        escrow.lockEscrow{value: netAmount}(
            orderId,
            merchant,
            address(0),
            netAmount,
            uint64(block.timestamp + 1 hours),
            bytes32(0),
            bytes32(0),
            keccak256("fuzz-receipt")
        );

        vm.prank(alice);
        escrow.confirmRelease(orderId);

        uint256 expectedFee = (netAmount * feeBps) / 10_000;
        uint256 expectedPayout = netAmount - expectedFee;

        uint256 merchantGain = merchant.balance - merchantBefore;
        uint256 feeGain = feeCollector.balance - feeBefore;

        assertEq(feeGain, expectedFee, "fee mismatch");
        assertEq(merchantGain, expectedPayout, "payout mismatch");
        assertEq(merchantGain + feeGain, netAmount, "rounding dust lost");
    }

    // -------------------------------------------------------------------------
    // 2. Split-Bill Edge Cases
    // -------------------------------------------------------------------------
    function test_SplitBillRejectsDuplicateContribution() public {
        bytes32 splitId = keccak256("split-dup");
        address[] memory participants = new address[](2);
        uint256[] memory shares = new uint256[](2);
        participants[0] = alice;
        participants[1] = bob;
        shares[0] = 2 ether;
        shares[1] = 2 ether;

        vm.prank(alice);
        escrow.createSplitBill(splitId, merchant, address(0), participants, shares, uint64(block.timestamp + 1 hours));

        vm.prank(alice);
        escrow.contributeSplit{value: 2 ether}(splitId);

        vm.prank(alice);
        vm.expectRevert(TekPayEscrow.AlreadyContributed.selector);
        escrow.contributeSplit{value: 2 ether}(splitId);
    }

    function test_SplitBillRejectsNonParticipantContribution() public {
        bytes32 splitId = keccak256("split-outsider");
        address[] memory participants = new address[](2);
        uint256[] memory shares = new uint256[](2);
        participants[0] = alice;
        participants[1] = bob;
        shares[0] = 1 ether;
        shares[1] = 1 ether;

        vm.prank(alice);
        escrow.createSplitBill(splitId, merchant, address(0), participants, shares, uint64(block.timestamp + 1 hours));

        vm.prank(outsider);
        vm.expectRevert(TekPayEscrow.NotParticipant.selector);
        escrow.contributeSplit{value: 1 ether}(splitId);
    }

    function test_SplitBillExpiryBoundaries() public {
        bytes32 splitId = keccak256("split-expiry");
        address[] memory participants = new address[](2);
        uint256[] memory shares = new uint256[](2);
        participants[0] = alice;
        participants[1] = bob;
        shares[0] = 1 ether;
        shares[1] = 1 ether;

        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        vm.prank(alice);
        escrow.createSplitBill(splitId, merchant, address(0), participants, shares, expiresAt);

        vm.prank(alice);
        escrow.contributeSplit{value: 1 ether}(splitId);

        // Refund before expiresAt -> NotExpired
        vm.prank(outsider);
        vm.expectRevert(TekPayEscrow.NotExpired.selector);
        escrow.refundSplit(splitId);

        // Contribution after expiresAt -> Expired
        vm.warp(uint256(expiresAt) + 1);
        vm.prank(bob);
        vm.expectRevert(TekPayEscrow.Expired.selector);
        escrow.contributeSplit{value: 1 ether}(splitId);
    }

    function test_SplitBillErc20SettlementMatchesNativeMec() public {
        bytes32 splitId = keccak256("split-tusdt");
        address[] memory participants = new address[](2);
        uint256[] memory shares = new uint256[](2);
        participants[0] = alice;
        participants[1] = bob;
        shares[0] = 40 * 1e6;
        shares[1] = 60 * 1e6;

        vm.prank(alice);
        escrow.createSplitBill(splitId, merchant, address(usd), participants, shares, uint64(block.timestamp + 2 hours));

        uint256 merchantBefore = usd.balanceOf(merchant);
        uint256 feeBefore = usd.balanceOf(feeCollector);

        vm.startPrank(alice);
        usd.approve(address(escrow), shares[0]);
        escrow.contributeSplit(splitId);
        vm.stopPrank();

        assertEq(usd.balanceOf(merchant), merchantBefore, "erc20 split must not settle early");

        vm.startPrank(bob);
        usd.approve(address(escrow), shares[1]);
        escrow.contributeSplit(splitId);
        vm.stopPrank();

        uint256 total = shares[0] + shares[1];
        uint256 expectedFee = (total * escrow.feeBps()) / 10_000;
        assertEq(usd.balanceOf(merchant) - merchantBefore, total - expectedFee, "erc20 merchant payout mismatch");
        assertEq(usd.balanceOf(feeCollector) - feeBefore, expectedFee, "erc20 fee mismatch");
    }

    // -------------------------------------------------------------------------
    // 3. Promo Boundary Cases
    // -------------------------------------------------------------------------
    function test_PromoRejectsWhenMaxClaimsReached() public {
        bytes32 promoId = keccak256("PROMO-LIMIT-1");
        vm.prank(merchant);
        escrow.createPromo(promoId, 1000, 1);

        uint256 gross = 10 ether;
        uint256 net = 9 ether;

        vm.prank(alice);
        escrow.lockEscrow{value: net}(
            keccak256("promo-limit-order-1"),
            merchant,
            address(0),
            gross,
            uint64(block.timestamp + 1 hours),
            promoId,
            ALICE_MEID,
            bytes32(0)
        );

        vm.prank(bob);
        vm.expectRevert(TekPayEscrow.PromoExhausted.selector);
        escrow.lockEscrow{value: net}(
            keccak256("promo-limit-order-2"),
            merchant,
            address(0),
            gross,
            uint64(block.timestamp + 1 hours),
            promoId,
            BOB_MEID,
            bytes32(0)
        );
    }

    function test_PromoRejectsWhenDeactivated() public {
        bytes32 promoId = keccak256("PROMO-PAUSE");
        vm.prank(merchant);
        escrow.createPromo(promoId, 1500, 50);

        vm.prank(merchant);
        escrow.setPromoActive(promoId, false);

        vm.prank(alice);
        vm.expectRevert(TekPayEscrow.PromoInactive.selector);
        escrow.lockEscrow{value: 8.5 ether}(
            keccak256("promo-paused-order"),
            merchant,
            address(0),
            10 ether,
            uint64(block.timestamp + 1 hours),
            promoId,
            ALICE_MEID,
            bytes32(0)
        );
    }

    function test_PromoRejectsZeroPayerMeId() public {
        bytes32 promoId = keccak256("PROMO-ZERO-MEID");
        vm.prank(merchant);
        escrow.createPromo(promoId, 1000, 50);

        vm.prank(alice);
        vm.expectRevert(TekPayEscrow.InvalidMeId.selector);
        escrow.lockEscrow{value: 9 ether}(
            keccak256("promo-zero-meid-order"),
            merchant,
            address(0),
            10 ether,
            uint64(block.timestamp + 1 hours),
            promoId,
            bytes32(0),
            bytes32(0)
        );
    }

    // -------------------------------------------------------------------------
    // 4. Subscription & AI Policy Boundary Cases
    // -------------------------------------------------------------------------
    function test_TopUpSubscriptionEnablesSubsequentCharge() public {
        bytes32 planId = keccak256("mec-monthly");
        bytes32 subId = keccak256("alice-mec-sub");

        vm.prank(merchant);
        escrow.createPlan(planId, address(0), 2 ether, 30 days);

        vm.prank(alice);
        escrow.subscribe{value: 2 ether}(subId, planId, 2 ether, 0);

        // First period charge consumes initial 2 MEC prepaid balance
        vm.prank(merchant);
        escrow.chargeSubscription(subId, 2 ether);

        (, , , , uint256 prepaidAfterFirst, , , ) = escrow.subscriptions(subId);
        assertEq(prepaidAfterFirst, 0, "prepaid should be depleted");

        // Top up 3 MEC and verify prepaid balance increases
        vm.prank(alice);
        escrow.topUpSubscription{value: 3 ether}(subId);

        (, , , , uint256 prepaidAfterTopUp, , , ) = escrow.subscriptions(subId);
        assertEq(prepaidAfterTopUp, 3 ether, "prepaid balance did not increase");

        // Advance to next period and charge 2 MEC successfully
        vm.warp(block.timestamp + 30 days);
        uint256 merchantBefore = merchant.balance;
        vm.prank(merchant);
        escrow.chargeSubscription(subId, 2 ether);

        uint256 expectedFee = (2 ether * uint256(escrow.feeBps())) / 10_000;
        assertEq(merchant.balance - merchantBefore, 2 ether - expectedFee, "sub charge after topUp mismatch");

        (, , , , uint256 prepaidRemaining, , uint32 chargeCount, ) = escrow.subscriptions(subId);
        assertEq(prepaidRemaining, 1 ether, "remaining prepaid mismatch");
        assertEq(chargeCount, 2, "chargeCount mismatch");
    }

    function test_WithdrawAgentReserveRevertsWhenInsufficient() public {
        vm.startPrank(alice);
        escrow.depositAgentReserve{value: 2 ether}();
        vm.expectRevert(abi.encodeWithSelector(TekPayEscrow.InsufficientReserve.selector, 2 ether, 3 ether));
        escrow.withdrawAgentReserve(3 ether);
        vm.stopPrank();
    }

    function test_AgentPayAllowsUnverifiedRecipientOnlyWhenFlagFalse() public {
        vm.startPrank(alice);
        escrow.depositAgentReserve{value: 10 ether}();
        escrow.setAgentPolicy(address(0), aiAgent, 5 ether, 10 ether, true, true);
        vm.stopPrank();

        // With requireVerifiedMeId == true, unverified recipient must revert
        vm.prank(aiAgent);
        vm.expectRevert(abi.encodeWithSelector(TekPayEscrow.RecipientNotVerifiedMeId.selector, unverifiedVendor));
        escrow.agentPay(alice, unverifiedVendor, address(0), 2 ether, keccak256("inv-blocked"));

        // Toggle requireVerifiedMeId == false -> payment to unverified recipient succeeds
        vm.prank(alice);
        escrow.setAgentPolicy(address(0), aiAgent, 5 ether, 10 ether, false, true);

        uint256 vendorBefore = unverifiedVendor.balance;
        vm.prank(aiAgent);
        escrow.agentPay(alice, unverifiedVendor, address(0), 2 ether, keccak256("inv-allowed"));

        uint256 expectedFee = (2 ether * uint256(escrow.feeBps())) / 10_000;
        assertEq(unverifiedVendor.balance - vendorBefore, 2 ether - expectedFee, "unverified vendor payout mismatch");
    }

    function assertEq(uint256 a, uint256 b, string memory msgStr) internal pure {
        require(a == b, msgStr);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TekPayUSD} from "../src/TekPayUSD.sol";
import {TekPayEscrow} from "../src/TekPayEscrow.sol";

interface Vm {
    function envUint(string calldata key) external returns (uint256);
    function envOr(string calldata key, address defaultVal) external returns (address);
    function addr(uint256 privateKey) external returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

/// @notice Deploy TekPayUSD + TekPayEscrow to ME Network Testnet (chainId: 400)
///         and seed verified demo merchants + a 1-per-ME-ID 15% promo campaign.
contract DeployTekPay {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external returns (TekPayUSD usd, TekPayEscrow escrow) {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address feeCollector = vm.envOr("FEE_COLLECTOR", deployer);

        vm.startBroadcast(pk);

        usd = new TekPayUSD();
        escrow = new TekPayEscrow(feeCollector);

        // Seed verified demo merchants for Demo Shop, Bank Bridge & AI Guardrail Lab
        escrow.registerVerifiedPayee(
            deployer,
            "me1tekpaymerchantdemo000000000000000000000",
            keccak256("MEID:TEKFIR:MERCHANT:001"),
            "Kola Commerce Storefront",
            true
        );

        // Seed Sybil-proof 15% off 1-per-ME-ID promo campaign
        escrow.createPromo(keccak256("HARBOR-WELCOME-15"), 1500, 500);

        vm.stopBroadcast();
    }
}

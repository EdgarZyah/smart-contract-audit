// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

interface IYieldVault {
    function pricePerShare() external view returns (uint256);
}

interface IUniswapV2Pair {
    function getReserves() external view returns (uint112, uint112, uint32);
    function token0() external view returns (address);
}

/// @notice Borrow USDC against YieldVault shares (yvS) as collateral.
/// yvS is valued as pricePerShare * (asset price in USDC from the asset/USDC Uniswap V2 pair).
contract LendingMarket is Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable collateral;   // yvS
    IERC20 public immutable usdc;         // 6 decimals
    IYieldVault public immutable vault;
    IUniswapV2Pair public pair;           // asset/USDC pair
    address public assetToken;

    uint256 public constant LTV_BPS = 8000;
    uint256 public constant LIQ_THRESHOLD_BPS = 8500;
    uint256 public constant LIQ_BONUS_BPS = 500;

    mapping(address => uint256) public collateralOf;
    mapping(address => uint256) public debtOf;

    constructor(IERC20 _collateral, IERC20 _usdc, IUniswapV2Pair _pair, address _asset) Ownable(msg.sender) {
        collateral = _collateral;
        usdc = _usdc;
        vault = IYieldVault(address(_collateral));
        pair = _pair;
        assetToken = _asset;
    }

    /// @return price of 1e18 asset in USDC (6 decimals)
    function assetPrice() public view returns (uint256) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (uint256 rAsset, uint256 rUsdc) = pair.token0() == assetToken ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        return rUsdc * 1e18 / rAsset;
    }

    function collateralValue(address user) public view returns (uint256) {
        return collateralOf[user] * vault.pricePerShare() / 1e18 * assetPrice() / 1e18;
    }

    function depositCollateral(uint256 amount) external {
        collateral.safeTransferFrom(msg.sender, address(this), amount);
        collateralOf[msg.sender] += amount;
    }

    function borrow(uint256 amount) external {
        debtOf[msg.sender] += amount;
        require(debtOf[msg.sender] <= collateralValue(msg.sender) * LTV_BPS / 10_000, "LTV");
        usdc.safeTransfer(msg.sender, amount);
    }

    function repay(uint256 amount) external {
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        debtOf[msg.sender] -= amount;
    }

    function withdrawCollateral(uint256 amount) external {
        collateralOf[msg.sender] -= amount;
        collateral.safeTransfer(msg.sender, amount);
    }

    function liquidate(address user, uint256 repayAmount) external {
        require(debtOf[user] > collateralValue(user) * LIQ_THRESHOLD_BPS / 10_000, "healthy");
        usdc.safeTransferFrom(msg.sender, address(this), repayAmount);
        debtOf[user] -= repayAmount;
        uint256 seize = repayAmount * (10_000 + LIQ_BONUS_BPS) / 10_000 * 1e18 / (vault.pricePerShare() * assetPrice() / 1e18);
        collateralOf[user] -= seize;
        collateral.safeTransfer(msg.sender, seize);
    }

    function setPair(IUniswapV2Pair p) external onlyOwner {
        pair = p;
    }
}

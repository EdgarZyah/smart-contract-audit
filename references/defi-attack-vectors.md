# DeFi primitive attack vectors

Protocol-type-specific bugs. Find the primitives the target uses and walk the matching sections. Most protocols combine several (a lending market that uses an ERC4626 vault as collateral, priced by an AMM oracle).

## Contents
- Vaults (ERC4626 and share-based accounting)
- AMMs and DEXes
- Lending and borrowing
- Staking and reward distribution
- Liquid staking and restaking
- Bridges and cross-chain
- Governance and timelocks
- Stablecoins and CDPs
- NFT marketplaces, auctions, and launchpads
- Perpetuals and derivatives

---

## Vaults (ERC4626 and share-based accounting)

- **First-depositor / inflation attack**: the attacker deposits 1 wei (gets 1 share), donates a large amount directly to the vault, and the next depositor's shares round down to 0 (or to far fewer shares). The attacker then redeems for the victim's funds. Check for virtual shares/assets offset (OZ 4.9+ `_decimalsOffset`), dead shares minted at init, or a minimum deposit. If `totalAssets()` uses `balanceOf(address(this))`, donation is possible.
- **Rounding direction**: `previewDeposit`/`deposit` and `previewRedeem`/`redeem` round down; `previewMint`/`mint` and `previewWithdraw`/`withdraw` round up. Wrong direction lets users extract dust repeatedly; it becomes a High if it can be looped profitably or the asset has few decimals.
- **`totalAssets` manipulation**: includes unrealized or manipulable values (strategy balances priced from spot, pending rewards), which lets an attacker deposit before an increase and withdraw after (sandwiching harvest or report calls). Look for a missing profit-unlock or lock-in period.
- **Share price as oracle**: other protocols pricing collateral with `convertToAssets` on a donation-susceptible vault.
- **Withdraw queue / strategy loss**: losses not socialized, so the first to exit escapes and later users eat the whole loss.
- **Missing `maxDeposit`/`maxWithdraw` compliance**: often Medium in contests if the protocol claims ERC4626 compliance.

## AMMs and DEXes

- **Spot price used anywhere** (as an oracle or in slippage computation) can be manipulated by a flash swap.
- **Invariant check bugs** in custom AMMs: `k` check after fees computed wrong, rounding favoring the trader, or the check skipped on some path.
- **Uniswap V2 forks**: modified fee constants not updated in both the swap and the `k` check (the classic 1000 vs 10000 mismatch), and `skim`/`sync` abuse.
- **Uniswap V3/V4 integrations**: `slot0` price manipulation, unsafe tick math casting, liquidity concentrated out of range, hooks (V4) with unchecked `msg.sender`, hook permissions mismatched with the address bits, and delta accounting errors in custom hooks.
- **Curve/Balancer integrations**: read-only reentrancy on `get_virtual_price`/`getRate`, and the Balancer rate-provider manipulation pattern.
- **Iterative solvers** (stableswap `get_D`/`get_y`, weighted-pool Newton loops): at extreme imbalance they can diverge, or a product term can collapse to 0, changing the curve shape and letting LP tokens mint from nothing. This was Yearn yETH in Nov 2025 ($9M). Fuzz add/remove liquidity at extreme ratios.
- **Repeated tiny withdrawals at an extreme pool state**: if the idle or active balance is pushed to a few wei (by flash loan), rounding on each withdrawal can be farmed. This was Bunni in Sep 2025 ($8.4M).
- **Router**: leftover tokens or ETH in the router can be stolen by the next caller, `multicall` + `msg.value` reuse, and arbitrary `path` with an attacker-deployed fake pool.
- **LP token pricing** with `reserves * price / supply` is manipulable. Use the fair-LP-price formula.

## Lending and borrowing

- **Oracle manipulation**: inflate collateral price → borrow everything → let the price revert → bad debt. This is the most common Critical.
- **Collateral factor / LTV / liquidation threshold mismatches**, health checks missing on some paths (withdraw collateral, transfer of collateral tokens, borrow via a delegate).
- **Liquidation**:
  - Incentive larger than collateral means it's unprofitable or reverts, leading to bad debt.
  - The borrower can block their own liquidation (see DoS).
  - Partial liquidation leaves dust positions that are unprofitable to liquidate.
  - Self-liquidation for profit.
  - Liquidation is possible while repayments are paused (unfair) or impossible while paused (bad debt).
- **Interest accrual**: state read before `accrueInterest()`, stale indexes, the first borrower setting the index, and rounding interest to zero for small borrows (interest-free loans).
- **Empty market exploit (Compound V2 forks)**: in a newly listed market with zero supply, the exchange rate can be inflated by donation, then a rounding-down redeem drains other markets. This caused the Hundred Finance and Onyx hacks. Check for markets with low or zero `totalSupply`.
- **Async / pending actions surviving liquidation**: a keeper-executed deposit or order that fails or stays pending while the position is liquidated or closed can leave "ghost" collateral that still counts. This was Abracadabra in Mar 2025 ($12.9M, GMX V2 cauldrons). Trace what every cleanup path does to in-flight orders.
- **Bad debt socialization** missing or exploitable.
- **Isolated vs shared pools**: one bad asset contaminating others.

## Staking and reward distribution

- **Reward-per-token accounting** (Synthetix StakingRewards pattern): `updateReward` missing on a state-changing path (transfer, stake-on-behalf), so rewards are stolen or lost.
- **Reward rate precision**: `rewardRate = reward / duration` rounds to 0 for low-decimal tokens, or leaves dust permanently stuck.
- **`notifyRewardAmount` called by anyone** with dust resets or extends the period and dilutes the rate.
- **Flash-stake**: deposit → claim → withdraw in one transaction if rewards are snapshotted at claim time without time weighting.
- **Reward token equal to staking token**: the reward balance is counted as stake.
- **Checkpointing errors** in vote-escrow (veToken) systems: decay math, epoch boundaries, and transferring locked positions.

## Liquid staking and restaking

- **Exchange-rate update frontrunning**: deposit before a positive oracle report, withdraw after (or exit before slashing).
- **Withdrawal queue**: request uses a stale rate, the queue can be clogged, and finalization rounding is off.
- **Slashing not propagated** to share price.
- **Operator and delegation** checks in restaking (EigenLayer-style): who can undelegate, withdrawal root collisions.

## Bridges and cross-chain

- **Message verification**: missing check of the source chain, source sender, or message hash; a signature threshold of 0 or misconfigured; a validator set that can be updated without the threshold.
- **Replay**: the same message processed twice (no nonce or `processed[hash]` check), or replayed on another chain.
- **Lock/mint mismatch**: minting on the destination without a matching lock, decimal mismatches across chains, or fee-on-transfer tokens bridged at face value.
- **Default-zero root**: an uninitialized trusted root of `0x00` lets a zero-proof pass (the Nomad pattern).
- **Failed message handling**: funds stuck forever, or a retry that can be front-run by someone else.
- **Gas griefing**: the relayer supplies just enough gas for the inner call to fail but the outer call to mark the message as processed.

## Governance and timelocks

- **Flash-loan voting**: votes counted from the current balance rather than from a snapshot at proposal creation.
- **Proposal threshold or quorum** computed from a manipulable supply.
- **Timelock bypass**: an admin function not routed through the timelock, or `execute` callable with an arbitrary target.
- **Delegation double-counting** when transferring tokens after delegating.
- **Emergency or guardian powers** wider than documented.

## Stablecoins and CDPs

- **Redemption ordering** and dust troves, plus a mint path whose collateral checks use a manipulable price.
- **Peg mechanism arbitrage** that extracts protocol reserves.
- **Liquidation during oracle outage**, and recovery-mode edge cases.

## NFT marketplaces, auctions, and launchpads

- **Signature order replay**: a missing nonce or cancel check, cross-collection orders, or a signed price that doesn't bind the token ID.
- **Royalty and fee accounting** errors, and `msg.value` reuse when buying multiple items.
- **Auction**: refunding the previous bidder with push payments (a DoS by a reverting bidder), late-bid extension griefing, or settlement callable before the end.
- **Launchpads / sales**: per-wallet caps bypassed via multiple addresses or contracts, refund + claim double-dip, or a merkle proof that doesn't bind the claimer address or the amount.
- **ERC721 `_safeMint` reentrancy** in batch mints that break per-wallet caps.

## Perpetuals and derivatives

- **Internal accounting values used as prices** (global average entry price, AUM, GLP/LP NAV) that a user action can move. Re-entering mid-update to skew them was GMX V1 in Jul 2025 ($42M).
- **Funding rate** manipulation, and skew-based pricing manipulated by opening and closing within a block.
- **Keeper and price-delay execution**: orders that can be executed at stale prices, or cancellation used as a free option (the user sees the price, then cancels).
- **PnL rounding**, and position-size limits checked against the wrong variable.
- **Liquidation price** computed without fees or funding, leading to bad debt.

# EVM / Solidity vulnerability classes

Use this as a hunting checklist. For each class: what to look for, why it breaks, and a typical fix. Mark each class as checked or N/A in the audit checklist.

## Contents
1. Access control and initialization
2. Reentrancy (all variants)
3. External calls and token handling
4. Arithmetic, rounding, and precision
5. Oracles and price data
6. Signatures and replay
7. Proxies and upgradeability
8. Frontrunning, MEV, and slippage
9. Denial of service and griefing
10. Low-level and EVM quirks
11. L2 and cross-chain specifics
12. Solidity version gotchas
13. Input validation

Each section maps to an OWASP Smart Contract Top 10 (2026) category. See `owasp-sc-top10.md` for the mapping and 2025 real-world exploit patterns.

---

## 1. Access control and initialization

- **Missing modifier** on a state-changing function (`setOracle`, `mint`, `setFeeRecipient`, `sweep`, `initialize`). Grep every `external`/`public` non-view function and ask who should be able to call it.
- **Unprotected `initialize`**: on implementation contracts behind proxies (the attacker initializes the implementation and then `selfdestruct`s it or delegatecalls through it, which mattered in the pre-Dencun UUPS case), or on clones and factory deployments where init happens in a separate transaction (frontrun init). Check for `_disableInitializers()` in the constructor.
- **Deploy and initialize in separate transactions** for ERC1967 proxies. Bots front-run initialization and plant dormant backdoor implementations, as in Kinto and a 2025 campaign costing over $10M. Check that deploy scripts initialize atomically (proxy constructor `_data`), and verify on-chain that deployed proxies are initialized.
- **Re-initialization**: missing `initializer` modifier, or `reinitializer(n)` misuse.
- **`msg.sender` compared to a caller-supplied field**: `require(msg.sender == op.sender)` or `require(msg.sender == params.owner)` authorizes nothing, because the attacker fills in the field. This was the Balancer V2 exploit in Nov 2025 (~$128M).
- **Meta-transaction / ERC-2771**: `_msgSender()` versus `msg.sender` mixed up, or a trusted forwarder that can be spoofed or set by anyone.
- **`tx.origin` auth**: phishable through a malicious contract.
- **Role confusion**: functions guarded by the wrong role; `DEFAULT_ADMIN_ROLE` granting more than expected; a role that can grant itself.
- **Two-step ownership missing** (usually Low/QA in contests).
- **Callback authentication**: Uniswap V4 hooks without `onlyPoolManager` (Cork, May 2025, ~$12M), and flash-loan callbacks (`onFlashLoan`, `uniswapV3SwapCallback`, `executeOperation`) that don't verify `msg.sender` is the real pool and that `initiator == address(this)`. This is a classic High: anyone can invoke the callback with crafted data.
- **Arbitrary call / multicall** functions taking `target` and `data`. These can be used to call `token.transferFrom(victim, attacker, allowance)` against users who approved the contract.

## 2. Reentrancy

- **Classic**: external call (ETH send, `call`, token transfer to a hook-enabled token) before state update. Check CEI (checks-effects-interactions).
- **Cross-function**: function A makes the external call, and the attacker re-enters function B, which reads the not-yet-updated state. `nonReentrant` on A alone doesn't help if B lacks it.
- **Cross-contract**: two contracts share state (vault + strategy, token + staking), and the guard is per contract.
- **Read-only reentrancy**: a view function (`getPrice`, `get_virtual_price`, `totalAssets`, `convertToShares`) returns inconsistent values mid-execution and is consumed by *another* protocol. The best-known case is Curve pools during `remove_liquidity` with ETH. Check whether the protocol reads prices from Curve or Balancer pools without calling the pool's reentrancy check.
- **Token hooks**: ERC777 `tokensReceived`, ERC721 `onERC721Received` (`_safeMint` and `safeTransferFrom`), ERC1155 `onERC1155Received`, and ERC4626 vaults wrapping hook tokens.
- **Guard bypass**: `nonReentrant` on internal functions, or proxies where the guard's storage slot collides.

## 3. External calls and token handling

- **Unchecked return values**: `token.transfer` returning false (USDT on mainnet doesn't return a bool, BNB and others return false). Use `SafeERC20`. Low-level `call` without checking `success`.
- **Fee-on-transfer tokens**: the contract credits `amount` but receives less. Compare balance before and after.
- **Rebasing tokens** (stETH, AMPL, aTokens): cached balances drift, and shares math breaks.
- **Tokens with weird decimals** (USDC 6, some 24), tokens that revert on zero transfer, tokens with blocklists (USDC, USDT; a blocklisted recipient can freeze a push-payment loop), upgradeable tokens, and tokens with multiple entry points.
- **`approve` race and USDT approve-to-nonzero revert**: use `forceApprove`.
- **ETH handling**: `msg.value` reused inside a loop or multicall (a single payment counted N times), stuck ETH with no withdraw, `payable` functions that accept ETH by mistake.
- **User-supplied call targets**: a router, swap target, or `swapData` / `calldata` blob that the protocol executes. If the protocol makes that call while holding approvals or a privileged in-execution context, the callee can call back into privileged functions. This was Arcadia (Jul 2025, $3.5M).
- **Return-data bombs**: an untrusted callee returning huge data causes out-of-gas in the caller.
- **`transfer` and `send` with the 2300 gas stipend**: these break for smart-contract wallets (Low/Medium).

## 4. Arithmetic, rounding, and precision

- **Rounding direction**: rounding must always favor the protocol. Deposits mint shares rounded down; withdrawals burn shares rounded up. Check every `mulDiv`, and use `mulDivUp` where the protocol must not lose value.
- **Division before multiplication**: precision loss, sometimes to zero, as in `reward = amount / totalSupply * rate`.
- **Rounding to zero lets an action happen for free**: borrow 1 wei with 0 collateral requirement, or withdraw dust repeatedly without burning shares.
- **Decimal mismatch**: mixing 6-decimal and 18-decimal amounts, or oracle feeds with 8 decimals against 18 assumed.
- **Unsafe downcasting**: `uint128(x)` silently truncates even in 0.8.x. Use `SafeCast`.
- **`unchecked` blocks**: verify that each one truly cannot overflow or underflow.
- **Signed/unsigned confusion**: `int256(x)` with `x > type(int256).max`, or `abs` of `type(int256).min`.
- **Pre-0.8 code without SafeMath**: overflow and underflow.

## 5. Oracles and price data

- **Spot price from an AMM** (`getReserves`, `slot0`, `balanceOf(pool)`): manipulable with a flash loan within one transaction. This is the most common Critical in DeFi bounties.
- **Chainlink**: missing staleness check (`updatedAt` against heartbeat), missing `answer > 0` check, ignoring `minAnswer` and `maxAnswer` circuit-breaker bounds, assuming 18 decimals, using a deprecated `latestAnswer`, no L2 sequencer uptime check on Arbitrum or Optimism, and the wrong heartbeat per feed.
- **TWAP**: a window that's too short, or manipulation becoming cheap on low-liquidity pools (multi-block manipulation is feasible since PoS proposers know their blocks in advance).
- **Exchange-rate oracles** for LSTs or vault shares that read `totalAssets / totalSupply` of a donation-susceptible vault.
- **Pyth**: confidence interval ignored, or `getPriceUnsafe` used.
- **Price assumed 1:1** for pegged assets (USDC = USD, stETH = ETH) during a depeg.

## 6. Signatures and replay

- **Missing nonce**: the same signature can be replayed.
- **Missing `chainId` or contract address in the digest**: cross-chain or cross-contract replay. Use EIP-712 with a domain separator, and cache-check `block.chainid` against forks.
- **`ecrecover` returns `address(0)`** on an invalid signature. If `signer` is unset (zero), anything validates.
- **Signature malleability**: raw `ecrecover` without the s-value check. Use OZ `ECDSA`.
- **Signature not binding all parameters**: the signer approved X, but `recipient`, `deadline`, or `amount` isn't in the hash.
- **`abi.encodePacked` with multiple dynamic types** causes hash collisions.
- **Permit frontrunning**: `permit` then `transferFrom` in one function. An attacker frontruns the permit call, the victim's transaction reverts, and the result is griefing. Wrap `permit` in try/catch.
- **ERC-1271**: smart-wallet signature checks that don't call `isValidSignature`, or that trust its return value without checking the magic value.

## 7. Proxies and upgradeability

- **Storage collision** between the proxy and implementation (non-EIP-1967 slots), or between versions (a reordered or inserted variable, a changed type, a missing `__gap`, or wrong ERC-7201 namespacing).
- **Uninitialized implementation** (see section 1).
- **Function selector clash** between proxy admin functions and implementation functions (Transparent proxy pattern).
- **UUPS**: `_authorizeUpgrade` without access control; an upgrade to an implementation without `upgradeTo` bricks the proxy.
- **`delegatecall` to a user-controlled address**: full takeover.
- **Constructor logic in the implementation**: never runs for the proxy, so immutables are fine but storage writes are lost.
- **Diamond (EIP-2535)**: facet storage collisions, and unprotected `diamondCut`.

## 8. Frontrunning, MEV, and slippage

- **No slippage parameter** (`minAmountOut = 0`) on swaps, deposits into AMMs, vault deposits or withdrawals, or liquidations. This is sandwich attack exposure.
- **No deadline** on swaps (`block.timestamp` as the deadline is equivalent to having none).
- **Slippage computed on-chain from the manipulable spot price** gives no protection.
- **First-depositor and initialization frontrunning** (see ERC4626 in `defi-attack-vectors.md`).
- **Commit-reveal missing** for auctions, games, or randomness. `block.prevrandao` and `blockhash` are predictable or influenceable.
- **Approval frontrunning** and `setPrice` frontrunning by users.

## 9. Denial of service and griefing

- **Unbounded loops** over user-growable arrays (withdraw queue, holders list), which hit the block gas limit.
- **Push payments in loops**: one reverting recipient (blocklisted, or a contract without `receive`) blocks everyone.
- **Dust-deposit or donation griefing** that blocks a strict-equality check (`require(balance == expected)`).
- **External dependency revert** blocks core flows: a paused Chainlink feed blocks liquidations, and a paused token blocks withdrawals.
- **Forced ETH** via `selfdestruct` or coinbase breaks `address(this).balance` invariants. (`selfdestruct` only sends ETH since Cancun, but it still forces it.)
- **Liquidation DoS**: a borrower can make their own liquidation revert (callbacks, blocklist, or front-running with a dust repay). This is often a High, because bad debt accrues.
- **Griefing a time-locked action** by resetting someone else's cooldown or deposit timestamp.

## 10. Low-level and EVM quirks

- `msg.sender` versus `tx.origin`; `address.code.length == 0` is true during a constructor, so "EOA only" checks can be bypassed.
- `CREATE2` address precomputation; redeploying a contract at the same address with different code via metamorphic contracts (pre-Cancun).
- `block.timestamp` used for short-window randomness or deadlines.
- Assembly: unchecked `returndatasize`, memory corruption, missing `mstore` cleanup, and incorrect free-memory-pointer handling.
- Shadowed state variables, wrong inheritance (C3 linearization) order, and a missing `virtual`/`override` causing the wrong function to run.
- `delete` on a struct containing a mapping doesn't clear the mapping.
- Precompile and `staticcall` assumptions on L2s that implement them differently.

## 11. L2 and cross-chain specifics

- Arbitrum `block.number` returns the L1 block number, so time-based logic using blocks breaks.
- `PUSH0` is unsupported on some chains with Solidity 0.8.20 or later and the default EVM version, which is a deploy-time issue.
- Sequencer downtime needs a Chainlink L2 sequencer feed with a grace period.
- Cross-chain messaging (LayerZero, CCIP, Wormhole, native bridges): missing source-chain or sender validation, replay across chains, failed-message handling that locks funds, non-blocking versus blocking queues, gas limits on the destination, and address aliasing (L1→L2 `msg.sender` is aliased on Arbitrum and Optimism).
- zkSync Era: `CREATE2` address derivation differs, `transfer` behaves differently, and `ecrecover` and other precompiles differ.

## 12. Solidity version gotchas

- Before 0.8.0: no built-in overflow checks.
- Before 0.6.x: constructor naming bugs and uninitialized storage pointers.
- Known compiler bugs: check `solc` version against https://docs.soliditylang.org/en/latest/bugs.html (examples: `abi.encodePacked` head overflow, the via-IR optimizer bugs in certain versions, and transient storage `delete` in 0.8.28 to 0.8.33 with via-IR).
- Transient storage (`tstore`/`tload`, 0.8.24 and later): values persist across calls *within the same transaction*. Reentrancy locks are fine, but per-call state assumptions can break in multicall or batched contexts.

## 13. Input validation (OWASP SC05)

Inputs are often only a contributing factor, but they're what make extreme-value exploits reachable (as in Cetus: unbounded liquidity met a flawed overflow guard).

- **Amounts**: 0, 1 wei, `type(uint256).max` (often a "use full balance" sentinel, so check every place it's interpreted), and values that make a later subtraction or division hit 0.
- **Bps / percentages**: fee or slippage above 10 000, collateral factor above liquidation threshold, LTV above 100%.
- **Addresses**: zero address; a user-supplied token, pool, oracle, or router that the protocol then trusts; a contract where an EOA is assumed (and vice versa); `address(this)` as recipient.
- **Arrays**: length mismatch between parallel arrays, duplicate entries (claim the same ID twice in one batch), and empty arrays skipping a check inside the loop.
- **IDs**: non-existent position, market, or token ID that returns default-zero structs (zero owner, zero debt) instead of reverting.
- **Asset authenticity**: listing or whitelisting flows that don't verify a token is genuine (Ionic Money, a counterfeit LBTC used as collateral).
- **Admin setters without bounds**: usually Low or QA in contests, but name the concrete broken invariant if the value is out of range.
- **Encoded payloads**: `abi.decode` of user bytes into structs that are trusted later; cross-chain payloads (see §11).

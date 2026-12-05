# OWASP Smart Contract Top 10 (2026)

Source: OWASP Smart Contract Top 10, 2026 edition (https://scs.owasp.org/sctop10/, repo `OWASP/www-project-smart-contract-top-10`, CC BY-NC-SA 4.0). This file is a condensed, audit-oriented summary for hunting, not a copy. Ranking is derived from 2025 incident data (SolidityScan Web3HackHub, SlowMist, BlockSec, DeFiHackLabs) plus a practitioner survey.

Use it three ways:
1. **Coverage frame.** Every audit checklist gets an OWASP row per category, so the user can see at a glance which of the industry-standard top risks were checked.
2. **Finding classification.** Tag each finding with its primary OWASP ID (and secondary IDs if it's a chain), e.g. `SC02 + SC04 + SC07`. Clients and many audit firms expect this, and triagers recognize it.
3. **Hunting from real exploits.** Each 2025 case below is a pattern that recurs. When the target resembles a case, check for the same root cause.

The biggest lesson of the 2026 list: **2025's large losses were multi-vector chains.** A rounding bug alone (SC07) is a Low; with a flash loan (SC04) and an extreme-ratio pool state (SC02) it became Bunni's $8.4M. When you find a "small" bug, always ask what amplifier turns it into a drain (see "Chaining" at the end).

## Contents
- SC01 Access Control Vulnerabilities
- SC02 Business Logic Vulnerabilities
- SC03 Price Oracle Manipulation
- SC04 Flash Loan–Facilitated Attacks
- SC05 Lack of Input Validation
- SC06 Unchecked External Calls
- SC07 Arithmetic Errors (rounding and precision)
- SC08 Reentrancy Attacks
- SC09 Integer Overflow and Underflow
- SC10 Proxy & Upgradeability Vulnerabilities
- Categories from earlier editions (still check them)
- Chaining: turning a small bug into a critical
- Mapping to this skill's references

---

## SC01:2026 Access Control Vulnerabilities
Unauthorized callers reach privileged behavior: mint/burn, reserve movement, pool reconfiguration, pause, upgrade, cross-chain routing.

Hunt for:
- Missing modifier or role check on a sensitive function
- **`msg.sender` compared against a caller-supplied field.** Any check of the form `require(msg.sender == params.sender)` authorizes nothing, because the attacker sets the field.
- Wrong `msg.sender` assumptions under `delegatecall`, meta-transactions (ERC-2771 `_msgSender()`), or multicall
- Unprotected initialize or re-initialize
- **Hook and callback entry points without caller validation**: Uniswap V4 hooks without `onlyPoolManager`, flash-loan callbacks, bridge receivers. Anyone can call them directly with crafted arguments.
- Privilege confusion across modules (trusted-address lists, role hierarchies where a role can grant itself)

2025 patterns:
- **Balancer V2 (Nov 2025, ~$128M).** `manageUserBalance` checked `msg.sender` against a user-provided `op.sender`, so the attacker set the field and acted as the pool controller (WITHDRAW_INTERNAL). It was chained with a rounding error in `_upscaleArray` (SC07).
- **Cork Protocol (May 2025, ~$12M).** A Uniswap V4 `beforeSwap` hook had no `onlyPoolManager` check. The attacker called it directly with arbitrary parameters and was credited derivative tokens.
- **Zoth (Mar 2025, $8.4M).** A single deployer EOA held upgrade rights; after its key was compromised, a malicious upgrade drained the vault. This is a centralization or key-management issue: usually out of scope for bounties as "admin trust", but report it as an informational finding in client audits.

## SC02:2026 Business Logic Vulnerabilities
The code does what it says, but what it says is economically exploitable. Each check passes on its own, yet the system's invariants break.

Hunt for:
- Invariants across modules: vault ↔ strategy ↔ gauge, collateral ↔ debt, supply ↔ backing, internal vs external balance
- Reward and fee logic: double counting, wrong beneficiary, claiming without stake
- Bypassable limits (borrow caps, mint limits, cooldowns, liquidation thresholds enforced on some paths but not others)
- **Path-dependent state machines**: sequences of legitimate actions (deposit → fail → liquidate → borrow) that reach states the designers never considered. Asynchronous flows (keeper-executed orders, two-step deposits) are prime targets.
- Math solvers or invariants that misbehave at extreme ratios

2025 patterns:
- **Abracadabra (Mar 2025, $12.9M).** A GMX V2 deposit designed to fail left tokens stuck in an order agent. Self-liquidation erased the position but not the pending order, and the leftover "ghost collateral" was then borrowed against. Check what happens to in-flight async orders when a position is liquidated or closed.
- **Yearn yETH (Nov 2025, $9M).** Highly imbalanced add/remove liquidity pushed the weighted stableswap's fixed-point solver into divergence. The product term collapsed to 0, the curve became constant-sum, and the attacker minted ~2.35×10⁵⁶ LP tokens. Test iterative solvers (`get_D`, `get_y`, Newton loops) at extreme imbalance.

## SC03:2026 Price Oracle Manipulation
The protocol trusts a price an attacker can move, or a stale or misconfigured one. In 2025, oracle manipulation was more often one link in a chain than the sole root cause.

Hunt for:
- DEX spot prices (reserves, `slot0`, `balanceOf(pool)`), short TWAPs, thin pools, JIT and concentrated-liquidity skew
- Off-chain feeds without staleness, deviation, round-completeness, or bounds checks; a single source with no fallback
- **Protocol-internal "prices"** that are really accounting values (global average short price, AUM, NAV, share price) and can be moved by user actions
- Cross-chain and L2 pricing (finality delays, sequencer ordering)

2025 patterns:
- **NGP Token (Sep 2025, ~$2M).** `getPrice()` read PancakeSwap/Uniswap V2 reserves. A flash-loan swap skewed it, which bypassed purchase limits and cooldowns.
- **GMX V1 (Jul 2025, $42M).** Reentrancy (SC08) let the attacker push the BTC global average short price down about 57×, which distorted AUM and GLP pricing. The attacker then bought GLP cheap and redeemed it high.

## SC04:2026 Flash Loan–Facilitated Attacks
Flash loans are a force multiplier, not a bug in themselves. Any design that assumes "capital at risk" or bounded position size breaks once anyone can hold huge balances for one transaction.

Hunt for:
- Governance or vote weight read from current balances
- Share and accounting formulas that assume bounded inputs, where repeated rounding at scale adds up
- Size-dependent liquidation and collateral checks
- Composability: protocols trusting another protocol's in-transaction pool state

2025 patterns:
- **Bunni (Sep 2025, $8.4M).** The attacker flash-borrowed 3M USDT and pushed the pool's USDC active balance to 28 wei, then made 44 tiny withdrawals that exploited round-down of the idle balance. USDC fell 85.7% while only 84.4% of liquidity was burned.
- **zkLend (Feb 2025, $9.5M, Starknet).** Rounding in `mint()` let repeated deposit/withdraw inflate `lending_accumulator`. Flash loans scaled the per-iteration gain into a drain.

When you see a rounding or precision issue, always ask: *can it be repeated in a loop, and can the base state be pushed to an extreme (near-empty pool, tiny supply) inside one transaction?*

## SC05:2026 Lack of Input Validation
External data reaches core logic without bounds, format, or authenticity checks. This often contributes to a loss rather than causing it alone, but it's frequently what makes an extreme-value exploit reachable.

Hunt for:
- Numeric parameters: amounts (0, 1 wei, `type(uint).max`), fees above 100%, slippage, rates, leverage, collateral factors, extreme liquidity values
- Addresses: zero address, an EOA where a contract is expected, user-supplied token, pool, router, or oracle addresses
- Arrays: length mismatches, duplicates, unsorted input where sorted is assumed
- Signed and off-chain data: expiry, nonce, chain ID, domain (overlaps SC01 and replay checks)
- Cross-chain payloads: format, source chain, sender
- Admin and governance inputs. Treat them as fallible: missing bounds on setters is a common Low or Medium in contests and a real risk in client audits.
- **Asset authenticity**: is the listed collateral token really the token it claims to be?

2025 patterns:
- **Cetus (May 2025, $223M, Sui).** The root cause was a flawed overflow guard (SC09), but nothing bounded the `liquidity` parameter (~2^113), which made the overflow reachable.
- **Ionic Money (Feb 2025, ~$6.9M).** A counterfeit LBTC was listed as collateral via social engineering. Nothing on-chain checked that the listed token was genuine, and 250 fake LBTC were used to borrow about $8.6M.

## SC06:2026 Unchecked External Calls
Calls to other contracts whose return value, revert behavior, gas use, or callback potential isn't handled. This is rarely the sole root cause, but it enables reentrancy, logic bugs, and inconsistent state.

Hunt for:
- Ignored return values (non-standard ERC20s, low-level `call` success)
- Hooks: ERC-777, ERC-721/1155 receivers, ERC-4626 `afterDeposit`/`beforeWithdraw`, `onFlashLoan`
- **Calls to user-supplied or configurable addresses**: routers, swap targets, `swapData` / `calldata` blobs executed by the protocol. If the protocol calls an attacker contract while holding elevated context (approvals, an "in-execution" flag, a trusted-caller status), the attacker can call back into privileged functions.
- Push payments in loops (overlaps DoS)

2025 patterns:
- **Arcadia Finance (Jul 2025, $3.5M).** `SwapLogic._swapRouter()` and `RebalancerSpot` executed arbitrary calls to a user-supplied router via `swapData`. The attacker's contract was both the router and a whitelisted account, and used the callback to spoof privileged context and call `setAssetManager()` / `flashAction()`.
- **GMX V1 (Jul 2025, $42M).** Refunds in `executeDecreaseOrder` sent ETH to an attacker-supplied address, handing over control mid-update (see SC08).

## SC07:2026 Arithmetic Errors (rounding and precision)
Truncation, scaling, unit conversion, and asymmetric rounding, especially in share, LP, interest, and AMM math. Distinct from SC09 (overflow).

Hunt for:
- Rounding direction in every share and asset conversion (should favor the protocol: mint down, burn up)
- Zero or near-zero total supply, first depositor, and extreme ratios where formulas degenerate
- Multi-step precision loss (division before multiplication, repeated scaling) that accumulates
- Accumulator and index math (interest indexes, reward-per-token) that a dust operation can push up
- Decimal and unit mismatches across tokens and oracles

2025 patterns: Bunni, zkLend (see SC04), and Balancer `_upscaleArray` rounding (see SC01). All three were exploited by **repetition plus an extreme base state**, not by a single large error.

## SC08:2026 Reentrancy Attacks
An external call lets the callee re-enter before state is final. The variants are single-function, cross-function, cross-contract, and read-only.

Hunt for:
- State writes after external calls (CEI violations)
- Callbacks and hooks (ERC-777, 721/1155 receivers, 4626 hooks, flash-loan callbacks)
- Cross-function and cross-module reentrancy where only one function is guarded
- Read-only reentrancy: view functions or prices consumed mid-callback
- **Unaudited patches.** The GMX V1 bug was introduced in a 2022 patch that was never audited. Diff deployed code against audited commits when possible.

2025 pattern: **GMX V1 (Jul 2025, $42M).** `executeDecreaseOrder` refunded to an attacker contract, which re-entered and manipulated the global average short price, AUM, and GLP valuation.

## SC09:2026 Integer Overflow and Underflow
Values leave the representable range. Solidity ≥0.8 reverts by default, but `unchecked`, assembly, pre-0.8 code, downcasts, and non-EVM semantics remain risky.

Hunt for:
- `unchecked` blocks and assembly with user-influenced operands
- Pre-0.8 code without SafeMath
- Unsafe downcasts (`uint128(x)`)
- Non-EVM semantics. Rust release builds wrap unless `overflow-checks = true`. In Move, `+` and `*` abort but **`<<` silently truncates**.
- **Custom "checked" helpers.** Verify the threshold by hand with boundary values.

2025 pattern: **Cetus (May 2025, $223M).** In `integer-mate`, `checked_shlw` used the mask `0xFFFFFFFFFFFFFFFF << 192` instead of rejecting `n >= 1 << 192`, so values ≥2^192 passed and `n << 64` truncated. `get_delta_a` then charged 1 token for enormous liquidity. The attack flow was: flash swap → narrow tick position → `add_liquidity` with crafted liquidity → remove → repay. Lesson: shared math libraries are high-value targets, so audit them even when they look like "just dependencies".

## SC10:2026 Proxy & Upgradeability Vulnerabilities
Misdesigned upgrade paths, initialization, admin controls, or storage layout.

Hunt for:
- Unprotected upgrade functions (UUPS `_authorizeUpgrade`, custom routers)
- Unprotected or re-callable `initialize`; implementations not locked with `_disableInitializers()`
- **Deploy-then-initialize in separate transactions**: the proxy can be front-run and initialized by an attacker
- Storage collisions between proxy and implementation, or between versions
- `delegatecall` context assumptions (`msg.sender`, `msg.value`)
- Upgrades without a timelock or held by an EOA (usually informational for bounties)
- Non-EVM: Solana program upgrade authority, Sui `UpgradeCap` and package versioning, Aptos upgrade policy

2025 patterns:
- **Kinto (Jul 2025, $1.55M)** and a **wider uninitialized-proxy campaign (2025, $10M+ across chains).** Bots scanned for freshly deployed, uninitialized ERC1967 proxies and initialized them first with implementations carrying dormant backdoors. The backdoors stayed dormant for months, then upgraded the proxies and minted or drained. For deployed targets, check on-chain that every proxy's initializer has run and that the implementation slot points to the expected code. In deploy scripts, check that deploy and init happen atomically.

---

## Categories from earlier editions (still check them)

The 2026 list dropped some earlier categories from the top 10 because they caused less 2025 loss, not because they disappeared. Keep them in the checklist:
- **Insecure Randomness** (SC09:2025, SC08:2023): `block.prevrandao`, `blockhash`, or timestamps used for value-bearing randomness; Sui and Aptos randomness test-and-abort.
- **Denial of Service** (SC10:2025, SC06:2023): unbounded loops, push payments, liquidation DoS, griefing.
- **Front-running / MEV** (SC05:2023): missing slippage and deadlines, commit-reveal.
- **Timestamp dependence** (SC03:2023) and **Gas limit** issues (SC09:2023).

## Chaining: turning a small bug into a critical

The 2025 incidents show the same structure repeatedly: **a weakness, plus an amplifier, plus a value exit**. When a finding looks Low or Medium, try each amplifier before settling on its severity:

| Weakness | Amplifiers to try | Real example |
|---|---|---|
| Rounding / precision (SC07) | flash loan for scale (SC04); push the pool to an extreme ratio; loop it N times | Bunni, zkLend, Balancer |
| Manipulable internal accounting value (SC02/SC03) | reentrancy mid-update (SC08); flash-loan deposit or withdraw | GMX V1 |
| Unbounded input (SC05) | flawed overflow guard (SC09) | Cetus |
| Arbitrary external call (SC06) | the protocol holds approvals or a privileged context during the call (SC01) | Arcadia |
| Async or failed action leaves state behind (SC02) | self-liquidation or close while it's pending | Abracadabra |
| Spoofable caller field (SC01) | rounding drain on the now-reachable function (SC07) | Balancer |

Report a chain as **one finding** with the root cause in the title and every link listed in the attack path. Tag it with all relevant OWASP IDs (primary first).

## Mapping to this skill's references

| OWASP 2026 | Where to dig deeper |
|---|---|
| SC01 Access Control | `evm-solidity.md` §1; `solana.md` §1; `move.md` §1, §4 |
| SC02 Business Logic | `defi-attack-vectors.md` (all), protocol model in SKILL.md |
| SC03 Oracle Manipulation | `evm-solidity.md` §5; `defi-attack-vectors.md` lending/AMM; `solana.md` §7 |
| SC04 Flash Loans | `defi-attack-vectors.md`; `poc-templates.md` flash-loan skeleton |
| SC05 Input Validation | `evm-solidity.md` §13; `solana.md` §1 (accounts are inputs) |
| SC06 Unchecked External Calls | `evm-solidity.md` §3; `solana.md` §3 (CPI) |
| SC07 Arithmetic Errors | `evm-solidity.md` §4; `defi-attack-vectors.md` vaults |
| SC08 Reentrancy | `evm-solidity.md` §2; `vyper.md` |
| SC09 Overflow/Underflow | `evm-solidity.md` §4, §12; `solana.md` §4; `move.md` §5 |
| SC10 Proxy & Upgradeability | `evm-solidity.md` §7; `move.md` §8 |

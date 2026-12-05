# Audit checklist

Mark each row: ✅ checked, no issue · 🐞 finding (link ID) · ➖ N/A · ⏳ not covered (say why)

## Scope and recon
| Item | Status | Notes |
|---|---|---|
| In-scope files / contracts listed, nSLOC counted | | |
| Known issues / previous audits / out-of-scope read | | |
| Protocol model written (actors, value flows, invariants) | | |
| External dependencies identified (oracles, tokens, protocols, bridges) | | |
| Compiler version checked for known bugs | | |

## Static analysis
| Item | Status | Notes |
|---|---|---|
| Analyzer(s) run, or noted as unavailable | | |
| All Medium/High hits triaged | | |

## OWASP Smart Contract Top 10 (2026) coverage
| ID | Category | Status | Findings / notes |
|---|---|---|---|
| SC01 | Access Control (incl. hook/callback caller checks, spoofable sender fields) | | |
| SC02 | Business Logic (invariants, path-dependent states, async leftovers, solvers) | | |
| SC03 | Price Oracle Manipulation (incl. internal accounting values used as price) | | |
| SC04 | Flash Loan–Facilitated (tried flash-loan amplification on every finding?) | | |
| SC05 | Lack of Input Validation | | |
| SC06 | Unchecked External Calls (incl. user-supplied call targets) | | |
| SC07 | Arithmetic Errors (rounding direction, repeated-op drift, extreme ratios) | | |
| SC08 | Reentrancy (single, cross-function, cross-contract, read-only) | | |
| SC09 | Integer Overflow/Underflow (unchecked, casts, Rust wrap, Move shifts, custom guards) | | |
| SC10 | Proxy & Upgradeability (init front-run, upgrade auth, storage layout) | | |
| (legacy) | Insecure randomness · DoS · front-running/MEV · timestamp · gas limit | | |

## Vulnerability classes
Keep only the section(s) for the ecosystem in scope.

### EVM (Solidity / Vyper)
| Class | Status | Notes |
|---|---|---|
| Access control and initialization | | |
| Reentrancy (classic, cross-function, cross-contract, read-only, hooks) | | |
| External calls and weird tokens | | |
| Arithmetic, rounding, and precision | | |
| Oracles and price manipulation | | |
| Signatures and replay | | |
| Proxies and upgradeability | | |
| Frontrunning, MEV, and slippage | | |
| DoS and griefing | | |
| Low-level / EVM quirks | | |
| L2 and cross-chain | | |
| DeFi primitive-specific (vault / AMM / lending / staking / bridge / gov) | | |

### Solana
| Class | Status | Notes |
|---|---|---|
| Signer checks | | |
| Owner / program checks | | |
| Account relationship constraints (has_one, mint, authority) | | |
| Type cosplay / discriminators | | |
| UncheckedAccount / remaining_accounts | | |
| Duplicate mutable accounts | | |
| PDA seeds and bumps | | |
| CPI target validation and reload | | |
| Arithmetic (overflow-checks, casts, rounding) | | |
| Account close / reinit / realloc | | |
| Token-2022 extensions | | |
| Oracles / economic | | |

### Move (Sui / Aptos)
| Class | Status | Notes |
|---|---|---|
| Capability / signer requirements on privileged functions | | |
| Function visibility (public vs package/friend vs entry) | | |
| Struct abilities (hot potato, copy, store) | | |
| Shared object / object ID validation | | |
| Generic type parameter binding | | |
| Arithmetic and custom math helpers (shifts!) | | |
| Randomness (test-and-abort) | | |
| Package versioning / upgrades | | |
| Oracles / economic | | |

## PoC and reporting
| Item | Status | Notes |
|---|---|---|
| PoC for every Critical/High (executed or explicitly marked not executed) | | |
| Severity checked against platform rubric | | |
| Validity pitfalls reviewed (admin trust, known issues, scope) | | |

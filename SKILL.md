---
name: smart-contract-audit
description: Security audit and pentest of smart contracts and web3 protocols for bug bounties and audit contests (Immunefi, Code4rena, Sherlock, Cantina, HackenProof). Covers EVM/Solidity, Vyper, Solana/Rust (Anchor and native), and Move (Sui/Aptos). Runs scoping and recon, triages static analyzers (Slither, Aderyn, Mythril), hunts vulnerabilities by class (reentrancy, access control, oracle and price manipulation, flash loans, rounding and precision, ERC4626 inflation, signature replay, proxy and upgrade bugs, missing signer or owner checks, PDA and account confusion, Move object and capability bugs), writes runnable Foundry, Anchor or Move PoC tests, and produces platform-ready findings reports with severity ratings and OWASP Smart Contract Top 10 (2026) classification and coverage. Use this skill whenever the user wants to audit, review, pentest, hack, or find bugs in a smart contract, DeFi protocol, dApp backend contract, bridge, vault, DEX, lending market, staking or token contract, mentions a bounty program or contest, pastes .sol/.vy/.move or Anchor code and asks "is this safe", asks for an exploit PoC or fork test, wants a finding written up, asks about the OWASP Smart Contract Top 10 or SCWE, or is working through CTFs like Ethernaut or Damn Vulnerable DeFi, even if they never say the word "audit".
---

# Smart Contract Audit (bug bounty / contest mode)

The goal is **valid, high-impact, provable findings**, not a long list of lint warnings. In bounties and contests, a single well-proven High is worth more than twenty Informationals, and an unproven or out-of-scope finding is worth nothing, or costs reputation. Everything below is in service of that.

## Rules of engagement (read first)

Bug bounty programs pay for findings and *ban* people who exploit live systems. Keep to these rules for both ethical and practical reasons:

- Prove exploits on a **local fork** (`anvil --fork-url`, `forge test --fork-url`, `solana-test-validator --clone`, Sui/Aptos localnet), never by sending transactions to mainnet or a public testnet deployment the program doesn't explicitly allow.
- Check the program's **scope, out-of-scope list, and known issues** before investing time. Previous audit reports and "acknowledged" issues are usually ineligible.
- Don't publish findings before the program allows it. Write reports for the program's private submission form.
- If the user is clearly targeting a contract they don't own without a program or authorization, frame the output as a disclosure report for the project, and don't produce mainnet attack scripts.

## Workflow

Work through these phases in order. Keep a running audit checklist (template: `assets/audit-checklist.md`) in the output so the user can see what has and hasn't been covered. Coverage gaps matter as much as findings, because they tell the hunter where to look next.

### 1. Scope and recon

1. Identify the ecosystem from the files: `.sol` means EVM/Solidity, `.vy` Vyper, `Anchor.toml` or `programs/*/src/lib.rs` Solana, `Move.toml` Sui or Aptos (check the dependencies to tell which).
2. Run the recon script to get a fast map of the codebase:
   ```bash
   node <skill-dir>/scripts/recon.js <path-to-repo-or-src> > recon.md
   ```
   It lists files with nSLOC, external/public entry points, privileged modifiers, and grep hits for risky patterns (delegatecall, low-level calls, `unchecked`, oracle reads, `ecrecover`, `invoke_signed`, `remaining_accounts`, etc.). The hits are **leads, not findings**.
3. Write a short **protocol model** before hunting, covering:
   - What the protocol does in one paragraph
   - Actors and trust levels (admin, keeper, user, liquidator, oracle, bridge relayer)
   - Where value sits (which contracts hold funds) and every path by which value leaves
   - Key invariants ("total shares × price ≤ total assets", "a user can only withdraw what they deposited plus yield", "only the owner of a position can close it")
   - External dependencies (oracles, tokens with weird behavior, other protocols, bridges)

   Most real bugs are broken invariants on a value-exit path, and this model is what makes them visible.
4. Read the README, docs, and previous audits if present, and note the known issues so you don't re-report them.

### 2. Static analysis triage

Check which tools are installed (`command -v forge slither aderyn myth echidna medusa halmos cargo anchor sui aptos`). If none are, say so, give the one-line install command from `references/tooling.md`, and continue with manual review; don't stall the audit waiting for tooling.

When tools are available, run them per `references/tooling.md`, then **triage every Medium and High detector hit**: confirm or dismiss each with a one-line reason. Most static hits are false positives (for example, reentrancy-benign on a `nonReentrant` function, or arbitrary-send to an admin-only function). A triaged table is useful to the user, while a raw dump isn't.

### 3. Manual hunting

This phase finds the bugs that pay. Read the reference for the ecosystem in scope:

| Ecosystem | Reference |
|---|---|
| Solidity / EVM (all EVM work) | `references/evm-solidity.md` |
| DeFi primitives (vaults, AMMs, lending, staking, bridges, governance) | `references/defi-attack-vectors.md` |
| Vyper | `references/vyper.md`, plus `evm-solidity.md` |
| Solana (Anchor or native) | `references/solana.md` |
| Move (Sui / Aptos) | `references/move.md` |

Also read `references/owasp-sc-top10.md` on every audit. It's the industry-standard **OWASP Smart Contract Top 10 (2026)**, ranked from 2025 incident data, and it gives you:
- **A coverage frame**: the audit checklist has a row per OWASP category, which clients and triagers recognize.
- **Real-world patterns**: the 2025 exploits behind each category (Balancer, Cetus, GMX, Bunni, Abracadabra, and others), to compare against the target.
- **Exploit chaining**: the biggest 2025 losses were chains (weakness + amplifier + value exit). A rounding bug becomes a drain once it's looped at scale with a flash loan against a near-empty pool. Before rating anything Low, try the amplifiers in the chaining table.

Hunting approach that works:

- **Follow the money.** Start at every function that transfers value out (withdraw, redeem, claim, liquidate, swap, bridge-release, emergency functions) and trace backward: who can call it, what inputs control the amount, what state it reads, and can that state be manipulated in the same transaction?
- **Check every assumption at the boundary.** For each external entry point, ask: what if the caller is an attacker contract? What if amounts are 0, 1 wei, or max? What if a token is fee-on-transfer, rebasing, has 6 or 24 decimals, or reverts on zero transfer? What if this is called twice, or out of order, or before initialization?
- **Diff against the standard.** Forked code (Compound, Uniswap V2/V3, Aave, OpenZeppelin, Solmate) is often modified. Find the diff, because bugs cluster in the changed lines.
- **Think in transactions an attacker controls:** flash loan → manipulate state → call victim function → restore state → repay.
- Walk the vulnerability classes in the reference file as a checklist and mark each one checked or N/A in the audit checklist.

### 4. Prove it (PoC)

Every Critical/High finding, and any Medium where the impact might be disputed, needs a runnable PoC. Judges and triagers reject "this could theoretically..." far more often than they reject proven bugs. See `references/poc-templates.md` for Foundry (local and mainnet-fork), Anchor/TypeScript, and Move test templates.

A good PoC:
- Starts from a realistic state (deployed protocol, real token, realistic balances), or forks mainnet at a pinned block
- Uses an `attacker` address with no special privileges
- Logs balances before and after, and asserts the attacker's profit or the victim's loss
- Is minimal: one test per finding, with a comment on each step

If the tools to run it aren't installed, still write the PoC file, state clearly that it was **not executed**, and give the exact command to run it. Never claim a PoC passes unless you ran it and saw it pass.

### 5. Severity and validity check

Before writing anything up, challenge each finding the way a judge would:
- Is it in scope? Is it a known or acknowledged issue?
- Does it require a privileged role to act maliciously? Most programs treat admin trust as out of scope, unless the bug lets a lesser role escalate.
- Is the precondition realistic? (Example: "requires the oracle to return 0" is usually Low.)
- What is the concrete impact: direct theft of funds, permanent freeze, temporary freeze, protocol insolvency, griefing, or no loss?

Rate severity using `references/severity-and-reporting.md`, which covers the Immunefi, Code4rena, Sherlock, and Cantina rubrics. They differ, so use the platform the user names, or Code4rena-style High/Medium/Low/QA if none is named. Downgrade honestly. Over-rating gets findings rejected and hurts the hunter's signal score.

### 6. Report

Write `audit-report.md` using the template in `references/severity-and-reporting.md`, containing:
1. A summary table of findings (ID, title, severity, status of PoC: run or not run)
2. One section per finding: title stating root cause and impact, severity with justification, OWASP SC Top 10 classification (primary ID first, e.g. `SC07 + SC04`), affected code with file:line links, description, attack walkthrough, impact, PoC (or a pointer to the test file), and recommended fix as a diff
3. The triaged static-analysis table
4. The completed audit checklist, including the OWASP SC Top 10 coverage table and areas not covered

Put PoC tests in their own files (for example `test/poc/H01_VaultInflation.t.sol`) next to the report.

## Output defaults

Unless the user asks for something else, produce:
- `audit-report.md`: findings, triage, and checklist
- `poc/` or `test/poc/`: one PoC per High/Critical finding
- A short chat summary listing each finding (severity and one-line description), whether each PoC was executed, and the most promising unexplored leads

For a quick question ("is this function safe?"), skip the full workflow. Answer directly, but still apply the hunting mindset and say what you didn't check.

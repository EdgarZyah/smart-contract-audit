# Severity rubrics and report template

## Contents
- Platform severity rubrics (Immunefi, Code4rena, Sherlock, Cantina)
- Validity pitfalls that get findings rejected
- Report template
- Writing tips

---

## Platform severity rubrics

Always use the rubric of the platform the user names. Each program can override it, so check the program page if available.

### Immunefi (Vulnerability Severity Classification System v2.3, smart contracts)
- **Critical**: direct theft of any user funds (at rest or in motion) other than unclaimed yield; permanent freezing of funds; protocol insolvency; governance voting result manipulation; unauthorized minting of NFTs or tokens.
- **High**: theft of unclaimed yield or royalties; permanent freezing of unclaimed yield; temporary freezing of funds (program defines the duration).
- **Medium**: smart contract unable to operate due to lack of token funds; block stuffing; griefing (no profit motive, but damage to users or protocol); theft of gas; unbounded gas consumption.
- **Low**: contract fails to deliver promised returns but doesn't lose value.
- Immunefi generally requires a **runnable PoC** and treats attacks requiring a compromised privileged key, or third-party oracle failure, as out of scope. Reports are paid by impact, often capped at a percentage of funds at risk, so estimate funds at risk from on-chain TVL.

### Code4rena
- **High (3)**: assets can be stolen, lost, or compromised directly, or indirectly if there's a valid attack path that doesn't have hand-wavy hypotheticals.
- **Medium (2)**: assets not at direct risk, but the function of the protocol or its availability could be impacted, or value leaks with a hypothetical attack path with stated assumptions but external requirements.
- **QA (Low / Non-critical)**: state handling, spec deviations, and anything not putting assets at risk. Submitted as one combined QA report.
- Admin-mistake and malicious-admin issues are usually invalid or QA. Check the contest's "Known issues" and bot report, because bot-found issues are out of scope.

### Sherlock
- **High**: direct loss of funds without (extensive) limitations of external conditions. The loss must be significant (roughly >1% and >$10 of principal, per current Sherlock rules).
- **Medium**: loss of funds requiring certain external conditions or specific states, or a loss that is highly constrained; breaks core functionality; DoS that locks funds for more than a week or impacts time-sensitive functions.
- No Lows/Informationals are rewarded. Admin trust assumptions in the README are binding. Read the contest README Q&A carefully.

### Cantina
Uses **Impact × Likelihood**:

| | Likelihood High | Medium | Low |
|---|---|---|---|
| **Impact High** | Critical | High | Medium |
| **Impact Medium** | High | Medium | Low |
| **Impact Low** | Medium | Low | Low/Info |

### Default (no platform named)
Use Critical / High / Medium / Low / Informational with an explicit Impact and Likelihood line for each finding.

## Validity pitfalls that get findings rejected

- Requires a trusted admin/owner to act maliciously or make a mistake (unless the README says the role is restricted or untrusted).
- Already in known issues, a previous audit, the bot report, or documented as intended design.
- Impact is "dust" (rounding of a few wei with no way to amplify).
- Relies on a token type the protocol explicitly doesn't support (check the README "weird tokens" answer).
- Relies on unrealistic gas, block, or timing assumptions.
- No coded PoC when the impact is non-obvious.
- Front-running "issues" on chains without a public mempool (Arbitrum, Base, Optimism). Usually invalid there.
- Out-of-scope file, contract, or chain.

## Report template

````markdown
# <Protocol> Security Review

| | |
|---|---|
| Scope | repo @ commit `<sha>`; files: ... |
| Platform / rubric | Code4rena / Immunefi / Sherlock / Cantina / internal |
| Methodology | manual review, Slither <ver>, Aderyn <ver>, Foundry PoCs |
| Date | YYYY-MM-DD |

## Summary

| ID | Title | Severity | PoC |
|---|---|---|---|
| H-01 | Attacker can steal first depositor's funds via share inflation | High | ✅ executed / ⚠️ written, not executed |
| M-01 | ... | Medium | — |

## Findings

### [H-01] <Root cause> allows <attacker> to <impact>

**Severity:** High. Impact: High (direct theft of deposits). Likelihood: High (no preconditions beyond an empty vault).

**Classification:** OWASP SC07:2026 Arithmetic Errors (primary) + SC02:2026 Business Logic. Add an SCWE ID from https://scs.owasp.org/SCWE/ only if you've verified it; never guess an ID.

**Location:** [`src/Vault.sol#L42-L58`](src/Vault.sol#L42-L58)

**Description**
What the code does, what it should do, why the gap is exploitable. Quote the vulnerable lines.

**Attack path**
1. Attacker calls `deposit(1)` while `totalSupply == 0` and receives 1 share.
2. Attacker transfers 10,000e18 tokens directly to the vault.
3. Victim deposits 19,999e18, and `shares = 19_999e18 * 1 / 10_000e18 = 1`.
4. ...

**Impact**
Concrete loss: who loses, how much, under what conditions. Quantify it.

**Proof of Concept**
`test/poc/H01_VaultInflation.t.sol`. Run with `forge test --match-path test/poc/H01_VaultInflation.t.sol -vvvv`.
<Paste the key part of the test and the console output if executed.>

**Recommendation**
```diff
- return assets * totalSupply() / totalAssets();
+ return assets.mulDiv(totalSupply() + 10 ** _decimalsOffset(), totalAssets() + 1, rounding);
```

---

## Static analysis triage

| Tool | Detector | Location | Verdict | Reason |
|---|---|---|---|---|

## Coverage checklist
<the completed audit-checklist.md>

## Leads not fully explored
- ...
````

## Writing tips

- The title states the **root cause and the impact**: "Missing `has_one = owner` on `Withdraw` lets anyone drain any vault", not "Access control issue".
- Use numbers, not adjectives. "The attacker gains 9,999 USDC per victim deposit" beats "significant loss".
- Keep one root cause per finding. If two symptoms share a root cause, they're one finding (judges merge them anyway).
- Make the recommendation a minimal diff, plus a note if a broader redesign is better.
- Be honest about PoC status. Writing "not executed: Foundry not installed" is fine; claiming a passing test you didn't run is not.

# Tooling: install, run, triage

Check what's present first:
```bash
for t in forge cast anvil slither aderyn myth echidna medusa halmos solc-select vyper cargo anchor solana sui aptos; do printf "%-12s" $t; command -v $t >/dev/null && echo yes || echo no; done
```
If a tool is missing, tell the user the install command and continue manually. Don't install system packages without asking, because installs modify the user's machine.

## Install commands

| Tool | Install |
|---|---|
| Foundry (forge, cast, anvil) | `curl -L https://foundry.paradigm.xyz \| bash && foundryup` |
| Slither | `pipx install slither-analyzer` (or `pip install slither-analyzer`), plus `pipx install solc-select && solc-select install <ver> && solc-select use <ver>` |
| Aderyn | `curl -L https://raw.githubusercontent.com/Cyfrin/aderyn/dev/cyfrinup/install \| bash && cyfrinup` (or `npm i -g @cyfrin/aderyn`) |
| Mythril | `pipx install mythril` (slow; best for small contracts) |
| Echidna | release binary from github.com/crytic/echidna |
| Medusa | release binary from github.com/crytic/medusa |
| Halmos | `pipx install halmos` |
| Vyper | `pipx install vyper==<ver>` |
| Solana / Anchor | `sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"`, then `cargo install --git https://github.com/coral-xyz/anchor avm && avm install latest && avm use latest` |
| Sui | `cargo install --locked --git https://github.com/MystenLabs/sui.git sui` (or `suiup`) |
| Aptos | `curl -fsSL "https://aptos.dev/scripts/install_cli.sh" \| sh` |

## Running

### Build first
- Foundry: `forge build` (check `foundry.toml` for `remappings`, `via_ir`, `evm_version`)
- Hardhat: `npx hardhat compile`. Slither works on Hardhat projects too.
- Missing dependencies: `forge install` or `npm ci`. Check `.gitmodules`.

### Slither
```bash
slither . --exclude-dependencies --filter-paths "test|script|lib|node_modules" --json slither.json
slither . --print human-summary            # overview
slither . --print function-summary          # per-function read/write/modifiers
slither . --print vars-and-auth             # state vars and who writes them: great for access control
slither . --print call-graph                # .dot output
slither-check-upgradeability . <Proxy> --new-contract-name <V2>   # proxy storage checks
```

### Aderyn
```bash
aderyn . -o aderyn-report.md
```

### Mythril (targeted, slow)
```bash
myth analyze src/Target.sol --solc-json remappings.json --execution-timeout 300
```

### Fuzzing / invariant testing
- Foundry invariants: `forge test --match-contract Invariant -vvv`, with `[invariant] runs = 256, depth = 100` in `foundry.toml`.
- Echidna: `echidna . --contract EchidnaTest --config echidna.yaml`
- Medusa: `medusa fuzz`

Write invariants straight from the protocol model ("sum of user balances == totalSupply", "vault never insolvent").

### Symbolic
- Halmos: `halmos --function check_` against `check_*` test functions.

## Triage guide: common false positives

Triage every Medium and High hit into **Confirmed / False positive / Needs PoC**, with a one-line reason.

| Detector | Usually a false positive when... | Real when... |
|---|---|---|
| `reentrancy-eth` / `reentrancy-no-eth` | the function is `nonReentrant` and all functions sharing state are too; or the call target is a trusted immutable contract | any external call to user-controlled addresses or hook tokens precedes a state write read by another entry point |
| `reentrancy-benign` / `reentrancy-events` | almost always | rarely matters; QA at most |
| `arbitrary-send-eth` / `arbitrary-send-erc20` | the destination is admin-set or `msg.sender` | `from` in `transferFrom` is a parameter, not `msg.sender`, and anyone can call it. Often Critical |
| `unchecked-transfer` | the token is known-safe and fixed (WETH) | arbitrary or user-supplied tokens (USDT etc.) |
| `uninitialized-state` | set in the initializer | used before init, or never set |
| `divide-before-multiply` | the result is intentionally floored | precision loss affects funds; check magnitude |
| `incorrect-equality` | comparing to constants | strict equality on balances (donation griefing) |
| `timestamp` | long time windows (days) | short-window randomness or deadlines |
| `weak-prng` | not used for value | lotteries or NFT rarity |
| `controlled-delegatecall` | target is fixed/admin-only | user-controlled target. Critical |
| `unprotected-upgrade` | `_authorizeUpgrade` has `onlyOwner` | missing auth or uninitialized implementation |
| `locked-ether` | there's a withdraw path | real stuck funds: Medium/Low |
| Aderyn "centralization risk" | always (admin trust is out of scope for most bounties) | n/a; report as QA only if the contest asks |

Static tools barely catch oracle manipulation, economic bugs, rounding exploits, or cross-contract logic. Those come from manual hunting.

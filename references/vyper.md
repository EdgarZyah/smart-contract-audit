# Vyper-specific issues

Vyper shares the EVM with Solidity, so walk `evm-solidity.md` as well. This file covers what differs.

## Compiler version is the first thing to check

Vyper has had serious compiler bugs. Read the `# @version` / `#pragma version` line and compare it against the GitHub security advisories (https://github.com/vyperlang/vyper/security/advisories). Key ones:

- **0.2.15, 0.2.16, 0.3.0: broken `@nonreentrant` lock**. Different functions using the same key got different storage slots, so cross-function reentrancy was possible. This caused the July 2023 Curve pool exploits (alETH, msETH, pETH, CRV/ETH). Any pool or contract on these versions that has ETH callbacks needs reentrancy analysis.
- **Before 0.3.8 and others**: various issues with `raw_call` returndata, `concat` buffer overflows, `sqrt` rounding, `extract32` reads, and the evaluation order of arguments (side effects in `slice`, `concat`, and builtins evaluated in unexpected order).
- **0.4.x**: newer module system; check `initializes:` / `uses:` correctness and storage layout overrides.

## Language-level differences

- No inheritance, so there are no overridden-function or linearization bugs, but logic is often duplicated between contracts and the copies drift. Diff them.
- `@nonreentrant` (key-based before 0.4, global in 0.4+). Check every external function that touches shared state has it, especially the `remove_liquidity`/`exchange` functions in Curve-style pools that send ETH.
- `raw_call` with `revert_on_failure=False` returns a success flag that must be checked.
- `send()` forwards 2300 gas.
- Integer types are bounds-checked (overflow reverts), but `unsafe_add`/`unsafe_sub`/`unsafe_mul`/`unsafe_div` skip checks. Audit each one like a Solidity `unchecked` block.
- `convert()` between types can revert or truncate depending on the version; check `convert(x, int128)` and similar narrowing conversions.
- Default arguments and `@external` functions with `msg.value` in loops.
- `selfdestruct` is deprecated; `create_forwarder_to` / `create_minimal_proxy_to` clones need init protection like Solidity clones.
- `empty()` and default zero values. A `HashMap` lookup of a missing key returns zero, which can stand in for a valid-looking address or ID.

## Curve-style code specifics

- `get_virtual_price` and `price_oracle` read-only reentrancy during ETH transfers in `remove_liquidity`. Integrators must call a reentrancy-checking function first (e.g. `claim_admin_fees` or `withdraw_admin_fees` with 0, depending on the pool).
- Newton-method `get_D`/`get_y` convergence: non-convergence reverts and blocks the pool; changing the amplification coefficient `A` between ramps alters prices.
- Admin fee and `admin_balances` accounting.

## Tooling

- Slither supports Vyper partially (better from 0.3.x). Run `slither contract.vy` after installing the matching Vyper version.
- Use `vyper -f ir,abi,bytecode` to inspect output. For tests, use Titanoboa (`pip install titanoboa`) or Foundry with `vm.deployCode` on Vyper-compiled bytecode (enable `ffi` for compilation).

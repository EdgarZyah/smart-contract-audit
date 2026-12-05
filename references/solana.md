# Solana (Anchor and native Rust) vulnerability classes

The Solana model differs fundamentally from the EVM: programs are stateless, and **every account is passed in by the caller**. The vast majority of Solana bugs come from trusting an account the attacker supplied. For every instruction, list each account and ask: *what stops the attacker from passing a different account here?*

## Contents
1. Account validation (the main bug class)
2. PDAs and seeds
3. CPI (cross-program invocation)
4. Arithmetic and precision
5. Account lifecycle
6. Token and Token-2022 specifics
7. Oracles and economic issues
8. Native (non-Anchor) programs

---

## 1. Account validation

- **Missing signer check**: an authority account that is not `Signer<'info>` (Anchor) or is not checked with `is_signer` (native). Anyone can act as the authority.
- **Missing owner check**: an account deserialized without verifying `account.owner == program_id` (or the expected program, such as SPL Token). The attacker creates a fake account with crafted data. Anchor's `Account<'info, T>` checks owner and discriminator; `UncheckedAccount`, `AccountInfo`, and manual `try_from_slice` don't.
- **Missing relationship checks**: the account is the right type but belongs to someone else. In Anchor, look for missing `has_one = authority`, `constraint = vault.mint == mint.key()`, and `token::authority = ...` / `token::mint = ...`. Example: a withdraw instruction checks that the `vault` is a `Vault` but not that `vault.owner == user.key()`.
- **Type cosplay / discriminator confusion**: two account types with the same layout. Without discriminator checks (native code, or `#[account(zero_copy)]` misuse), one can be passed as the other.
- **`UncheckedAccount` / `AccountInfo` with a `/// CHECK:` comment**: read every one and verify the comment's claim is actually enforced in code.
- **`remaining_accounts`**: never validated by Anchor. Every use needs manual owner, key, and type checks.
- **Duplicate mutable accounts**: the same account passed as both `from` and `to`. The balance gets double-counted, or the last write wins. Add `constraint = a.key() != b.key()`.
- **Sysvar spoofing**: native programs reading `Clock`, `Rent`, or `Instructions` from a passed account without checking its address. Use `Sysvar::get()` or `Sysvar<'info, T>`.
- **Instructions sysvar introspection**: checking that "the previous instruction was X" with a wrong index, or without checking `program_id`, is bypassable.

## 2. PDAs and seeds

- **Non-canonical bump**: using `create_program_address` with a user-supplied bump instead of `find_program_address` or a stored canonical bump allows multiple valid PDAs for the same seeds.
- **Seed collisions**: seeds built from variable-length user strings without delimiters (`["pool", a, b]` where `a + b` can be shifted), or the same seed prefix used for different account types.
- **Missing user key in seeds**: a PDA shared across users when it should be per-user, which lets one user operate on another's PDA.
- **PDA signing authority over too much**: a single global PDA owning all vaults, combined with a missing relationship check, lets an attacker drain other pools.

## 3. CPI

- **Arbitrary CPI**: invoking a program whose ID comes from an account the attacker passed (`token_program: AccountInfo`) without checking it equals `spl_token::ID`. The attacker substitutes a malicious program. Anchor's `Program<'info, Token>` checks this.
- **Signer privilege forwarding**: `invoke_signed` passes PDA signer seeds to a program the attacker can choose.
- **Stale data after CPI**: Anchor accounts aren't refreshed after a CPI that mutates them. Call `.reload()` before reading.
- **Reentrancy**: limited (programs can't re-enter themselves via CPI except through direct self-recursion), but CPI into an untrusted program can still mutate shared accounts or consume compute.
- **Account ownership change via CPI** (`assign`): check that accounts still have the expected owner after calling an untrusted program.

## 4. Arithmetic and precision

- Rust release builds **wrap on overflow** unless `overflow-checks = true` is in `Cargo.toml` `[profile.release]`. Check this first. Then look for raw `+ - *` versus `checked_*` and `saturating_*` (saturating can silently hide bugs).
- `as` casts silently truncate (`u128 as u64`, `i64 as u64`).
- Division rounding direction (same principle as EVM: favor the protocol), and floating-point use (`f64`) in financial math, which is non-deterministic and lossy.
- Token decimals mismatch across mints.

## 5. Account lifecycle

- **Closing accounts**: lamports drained but data not zeroed and the discriminator not set to closed (pre-Anchor `close` patterns) lets the account be "revived" in the same transaction by refunding rent. Use Anchor `close = recipient`.
- **Reinitialization**: `init_if_needed` without a check that the account isn't already initialized, or a manual `initialize` that can be called twice to overwrite the authority.
- **Rent exemption**: accounts that can be drained below the rent-exempt minimum.
- **Realloc**: `realloc` without zero-initializing new space (`realloc::zero = true` when shrinking then growing).

## 6. Token and Token-2022 specifics

- Token account `owner` versus account `owner`: the SPL token account's `owner` field is the wallet authority, while `AccountInfo.owner` is the token program. Confusing the two is a common bug.
- Missing `mint` checks on token accounts (the attacker passes a worthless-mint token account as "USDC").
- **Token-2022 extensions**: transfer fees (received is less than sent), transfer hooks (arbitrary CPI during a transfer), permanent delegate (a third party can move tokens out of the vault), `MintCloseAuthority`, confidential transfers, and default-frozen accounts. Programs that accept arbitrary Token-2022 mints must handle each one or reject them.
- Associated token account assumptions: users can hold non-ATA token accounts.

## 7. Oracles and economic issues

- **Pyth**: price staleness (`publish_time`), confidence interval ignored, `get_price_unchecked`, wrong feed account (validate the feed ID or account key), and exponent handling.
- **Switchboard**: staleness and the variance threshold.
- **AMM spot price** from a pool's token account balances, which can be manipulated within one transaction (flash loans exist on Solana: Solend, marginfi, Kamino).
- All DeFi classes from `defi-attack-vectors.md` still apply at the economic level.

## 8. Native (non-Anchor) programs

Everything Anchor does automatically must be done by hand. Check every instruction for: `is_signer`, `owner == program_id`, discriminator/type tag, `is_writable`, key equality for expected program IDs and sysvars, and initialization flags. Borsh deserialization of untrusted data with `try_from_slice` on a wrong-length buffer may succeed with `unpack_unchecked`-style helpers.

## Tooling and testing

- Static: `cargo clippy`, `cargo audit` for dependencies, and Anchor's own checks (`anchor build` warns on some `/// CHECK` issues). Sec3 X-ray and Soteria-style analyzers if available.
- Fuzzing: Trident (`trident-cli`) for Anchor programs.
- PoC: Anchor TypeScript tests (`anchor test`), Bankrun (`solana-bankrun`) or LiteSVM for fast Rust/TS tests, or `solana-program-test`. To fork mainnet state: `solana-test-validator --clone <ACCOUNT> --url mainnet-beta`, or `--clone-upgradeable-program`.

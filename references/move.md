# Move (Sui and Aptos) vulnerability classes

Move's type system prevents many EVM bugs outright: there's no dynamic dispatch reentrancy in the classic sense, resources can't be copied or dropped unless the type has those abilities, and integer overflow aborts. Bugs move up to **logic, access control, and object/capability design**.

Identify the flavor from `Move.toml` dependencies: `Sui` (object-centric, `sui::object`, `TxContext`) or `AptosFramework` (account-centric, `signer`, global storage `move_to`/`borrow_global`).

## Contents
1. Access control and capabilities
2. Abilities and type safety
3. Sui object model
4. Aptos global storage and signer
5. Arithmetic
6. Generics and type confusion
7. Economic / DeFi
8. Upgrades and versioning

---

## 1. Access control and capabilities

- **Capability not required**: an admin function (`set_fee`, `pause`, `withdraw_fees`) that's `public` or `entry` but takes no `&AdminCap` / `&signer` check. Grep every `public fun` and `public entry fun` for what authorizes it.
- **Capability leakage**: an `AdminCap` with `store` ability can be wrapped, transferred, or shared. A `public fun` that returns a capability, or creates one, lets anyone mint authority.
- **Capability not bound to its object**: `PoolCap` accepted for any pool. Check that `cap.pool_id == object::id(pool)`.
- **`public` vs `public(package)` / `public(friend)` vs `entry`**: internal helpers accidentally exposed as `public` can be called by any other module, which bypasses the checks that the entry functions perform. This is very common.
- **Witness / one-time-witness misuse**: a witness type with `drop` that can be constructed outside its module, or OTW checks (`sui::types::is_one_time_witness`) missing in `init`-like functions.

## 2. Abilities and type safety

- Check which structs have `copy`, `drop`, `store`, `key`. A receipt or "hot potato" (flash loan receipt) **must have no abilities**, so it must be consumed in the same transaction. If a flash-loan receipt has `drop`, the loan never has to be repaid.
- A value-bearing struct (`Coin`-like, position, ticket) with `copy` lets value be duplicated.
- `store` on a type that should be soulbound allows transfer.

## 3. Sui object model

- **Shared vs owned objects**: anyone can pass any shared object as an argument. Functions taking `&mut Pool` must validate it's the expected pool (or that the caller's cap matches).
- **Object ID confusion**: passing a different object of the same type (a different user's `Position`, a different `Pool<A,B>`). Owned objects are protected by ownership, but shared and wrapped ones aren't.
- **`transfer::public_transfer` vs `transfer::transfer`**: the latter enforces module-defined transfer rules; `public_transfer` requires `store`.
- **Dynamic fields**: key collisions between different logical fields, or unbounded growth.
- **`Balance` vs `Coin`**: zero-value coin handling, `coin::split` with an amount larger than the balance aborts (DoS if the attacker can influence it), and `balance::destroy_zero` abort.
- **Clock**: `&Clock` must be the system clock at `0x6`; it's enforced by type, but check the time units (ms).
- **Programmable transaction blocks (PTBs)**: an attacker composes many calls atomically. Any multi-step invariant that relies on "users call A then B in separate transactions" breaks. The hot-potato pattern must be used to enforce ordering.
- **Randomness**: `sui::random` must be used from a private `entry` function. If it's used in a `public` function, a PTB can inspect the result and abort on a bad outcome (test-and-abort attack).

## 4. Aptos global storage and signer

- **`&signer` checks**: verify `signer::address_of(account) == expected_admin` where needed. Functions that take an `address` instead of a `&signer` for the actor are a red flag.
- **Resource account / `SignerCapability` exposure**: a stored `SignerCapability` that any public function can use to create a signer for the protocol account means full takeover.
- **`move_to` / `borrow_global_mut` addressing**: operating on a user-supplied address instead of the signer's address.
- **`acquires` and resource existence**: `exists<T>(addr)` checks missing, so an abort leads to DoS, or a different flow is taken.
- **Objects (Aptos object model)**: `ExtendRef`, `TransferRef`, `DeleteRef` stored or exposed improperly. `ungated_transfer` enabled unexpectedly.
- **Fungible Asset (FA) dispatchable hooks**: deposit and withdraw hooks run custom code (similar to Token-2022 transfer hooks), and amounts can differ.
- **Randomness**: `#[randomness]` entry functions must be private `entry` (not `public`), for the same test-and-abort reason as Sui. Also watch for undergasing attacks, where the attacker provides just enough gas for the favorable branch.

## 5. Arithmetic

- Overflow aborts (no silent wrap), but **underflow and overflow aborts are DoS vectors** if an attacker can push a value to the limit.
- Bit shifts do **not** abort on overflow in Move (`<<` silently discards high bits). This was the root cause of the Cetus exploit (May 2025, a flawed `checked_shlw` overflow check in liquidity math). Audit every custom `checked_*` / `mul_shr` / `full_mul` helper in math libraries by hand.
- Division rounding direction and precision loss, using u64 where u128 is needed for intermediate products, and fixed-point library errors.

## 6. Generics and type confusion

- `Pool<CoinA, CoinB>` functions that accept `Coin<T>` with a generic `T` not tied to the pool's type parameters let an attacker deposit a worthless token. Make sure type parameters are constrained by the pool type.
- A generic `T` for a reward token that isn't checked against a stored `TypeName` (`type_name::get<T>()`).
- Phantom type parameters that allow cross-market confusion.

## 7. Economic / DeFi

All classes in `defi-attack-vectors.md` apply. On Move specifically: flash loans (hot potato) combined with spot-price oracles from on-chain pools, and share-accounting inflation attacks on vaults.

## 8. Upgrades and versioning

- Sui packages are immutable, but upgrades create new versions. Shared objects should carry a `version` field checked by every function. Without it, users can call old buggy package versions against new objects.
- Upgrade policy (`compatible`, `additive`, `dep_only`, `immutable`) and who holds the `UpgradeCap`.
- Aptos: `upgrade_policy` in `Move.toml`, and compatible upgrades that can change function logic but not signatures.

## Tooling and testing

- `sui move test` / `aptos move test` with `#[test]` and `#[expected_failure]` functions; `test_scenario` (Sui) for multi-transaction, multi-user flows.
- Move Prover (`aptos move prove` / `sui-prover`) for formal specs on critical invariants.
- `sui move build --lint`, `aptos move lint`.

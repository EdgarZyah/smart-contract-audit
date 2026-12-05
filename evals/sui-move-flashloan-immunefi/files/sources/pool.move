module lendpool::pool {
    use sui::balance::{Self, Balance};
    use sui::coin::{Self, Coin};

    const EInsufficient: u64 = 1;
    const ERepay: u64 = 2;
    const FEE_BPS: u64 = 9; // 0.09%

    public struct AdminCap has key, store { id: UID }

    public struct Pool<phantom T> has key {
        id: UID,
        reserve: Balance<T>,
        fees: Balance<T>,
        total_shares: u64,
    }

    public struct LpPosition<phantom T> has key, store {
        id: UID,
        pool_id: ID,
        shares: u64,
    }

    /// Flash loan receipt: must be returned to `repay` in the same PTB.
    public struct FlashReceipt has drop {
        pool_id: ID,
        amount: u64,
    }

    fun init(ctx: &mut TxContext) {
        transfer::transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
    }

    public fun create_pool<T>(_cap: &AdminCap, ctx: &mut TxContext) {
        transfer::share_object(Pool<T> {
            id: object::new(ctx),
            reserve: balance::zero(),
            fees: balance::zero(),
            total_shares: 0,
        });
    }

    public fun deposit<T>(pool: &mut Pool<T>, c: Coin<T>, ctx: &mut TxContext): LpPosition<T> {
        let amount = coin::value(&c);
        let reserve = balance::value(&pool.reserve);
        let shares = if (pool.total_shares == 0) { amount } else { amount * pool.total_shares / reserve };
        balance::join(&mut pool.reserve, coin::into_balance(c));
        pool.total_shares = pool.total_shares + shares;
        LpPosition { id: object::new(ctx), pool_id: object::id(pool), shares }
    }

    public fun withdraw<T>(pool: &mut Pool<T>, pos: LpPosition<T>, ctx: &mut TxContext): Coin<T> {
        let LpPosition { id, pool_id: _, shares } = pos;
        object::delete(id);
        let amount = shares * balance::value(&pool.reserve) / pool.total_shares;
        pool.total_shares = pool.total_shares - shares;
        coin::take(&mut pool.reserve, amount, ctx)
    }

    public fun flash_borrow<T>(pool: &mut Pool<T>, amount: u64, ctx: &mut TxContext): (Coin<T>, FlashReceipt) {
        assert!(balance::value(&pool.reserve) >= amount, EInsufficient);
        let c = coin::take(&mut pool.reserve, amount, ctx);
        (c, FlashReceipt { pool_id: object::id(pool), amount })
    }

    public fun flash_repay<T>(pool: &mut Pool<T>, c: Coin<T>, receipt: FlashReceipt) {
        let FlashReceipt { pool_id, amount } = receipt;
        assert!(pool_id == object::id(pool), ERepay);
        let fee = amount * FEE_BPS / 10_000;
        assert!(coin::value(&c) >= amount + fee, ERepay);
        let mut b = coin::into_balance(c);
        balance::join(&mut pool.fees, balance::split(&mut b, fee));
        balance::join(&mut pool.reserve, b);
    }

    public fun collect_fees<T>(pool: &mut Pool<T>, ctx: &mut TxContext): Coin<T> {
        let amount = balance::value(&pool.fees);
        coin::take(&mut pool.fees, amount, ctx)
    }

    public fun reserve<T>(pool: &Pool<T>): u64 { balance::value(&pool.reserve) }
}

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

declare_id!("StkG1111111111111111111111111111111111111111");

#[program]
pub mod staking {
    use super::*;

    pub fn initialize_pool(ctx: Context<InitializePool>, reward_rate: u64) -> Result<()> {
        let pool = &mut ctx.accounts.pool;
        pool.admin = ctx.accounts.admin.key();
        pool.stake_mint = ctx.accounts.stake_mint.key();
        pool.vault = ctx.accounts.vault.key();
        pool.reward_rate = reward_rate;
        pool.bump = ctx.bumps.pool;
        Ok(())
    }

    pub fn create_position(ctx: Context<CreatePosition>) -> Result<()> {
        let pos = &mut ctx.accounts.position;
        pos.owner = ctx.accounts.owner.key();
        pos.pool = ctx.accounts.pool.key();
        pos.amount = 0;
        pos.last_update = Clock::get()?.unix_timestamp;
        Ok(())
    }

    pub fn stake(ctx: Context<Stake>, amount: u64) -> Result<()> {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
        )?;
        let pos = &mut ctx.accounts.position;
        pos.pending_rewards = pos.pending_rewards + accrued(pos, ctx.accounts.pool.reward_rate)?;
        pos.amount = pos.amount + amount;
        pos.last_update = Clock::get()?.unix_timestamp;
        Ok(())
    }

    pub fn unstake(ctx: Context<Unstake>, amount: u64) -> Result<()> {
        let pos = &mut ctx.accounts.position;
        require!(pos.amount >= amount, StakingError::Insufficient);
        pos.pending_rewards = pos.pending_rewards + accrued(pos, ctx.accounts.pool.reward_rate)?;
        pos.amount = pos.amount - amount;
        pos.last_update = Clock::get()?.unix_timestamp;

        let pool = &ctx.accounts.pool;
        let seeds: &[&[u8]] = &[b"pool", pool.stake_mint.as_ref(), &[pool.bump]];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.vault.to_account_info(),
                    to: ctx.accounts.destination.to_account_info(),
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[seeds],
            ),
            amount,
        )?;
        Ok(())
    }

    pub fn set_reward_rate(ctx: Context<SetRewardRate>, rate: u64) -> Result<()> {
        ctx.accounts.pool.reward_rate = rate;
        Ok(())
    }
}

fn accrued(pos: &Position, rate: u64) -> Result<u64> {
    let now = Clock::get()?.unix_timestamp;
    let elapsed = (now - pos.last_update) as u64;
    Ok(pos.amount * rate * elapsed / 1_000_000)
}

#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(init, payer = admin, space = 8 + Pool::LEN, seeds = [b"pool", stake_mint.key().as_ref()], bump)]
    pub pool: Account<'info, Pool>,
    pub stake_mint: Account<'info, Mint>,
    #[account(token::mint = stake_mint, token::authority = pool)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreatePosition<'info> {
    #[account(init, payer = owner, space = 8 + Position::LEN, seeds = [b"position", pool.key().as_ref(), owner.key().as_ref()], bump)]
    pub position: Account<'info, Position>,
    pub pool: Account<'info, Pool>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Stake<'info> {
    #[account(mut, has_one = owner, has_one = pool)]
    pub position: Account<'info, Position>,
    pub pool: Account<'info, Pool>,
    #[account(mut, address = pool.vault)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub user_token: Account<'info, TokenAccount>,
    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Unstake<'info> {
    #[account(mut, has_one = pool)]
    pub position: Account<'info, Position>,
    pub pool: Account<'info, Pool>,
    #[account(mut, address = pool.vault)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub destination: Account<'info, TokenAccount>,
    pub owner: Signer<'info>,
    /// CHECK: token program, validated by the CPI
    pub token_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct SetRewardRate<'info> {
    #[account(mut)]
    pub pool: Account<'info, Pool>,
    pub admin: Signer<'info>,
}

#[account]
pub struct Pool {
    pub admin: Pubkey,
    pub stake_mint: Pubkey,
    pub vault: Pubkey,
    pub reward_rate: u64,
    pub bump: u8,
}
impl Pool { pub const LEN: usize = 32 * 3 + 8 + 1; }

#[account]
pub struct Position {
    pub owner: Pubkey,
    pub pool: Pubkey,
    pub amount: u64,
    pub pending_rewards: u64,
    pub last_update: i64,
}
impl Position { pub const LEN: usize = 32 * 2 + 8 * 3; }

#[error_code]
pub enum StakingError {
    #[msg("insufficient stake")]
    Insufficient,
}

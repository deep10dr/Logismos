-- =============================================================================
-- Logismos Expense Monitor — Recurring Bill Payment Updates (Paid / Unpaid)
-- Lets Admin and Home Members confirm whether regular bills are paid each period.
-- =============================================================================

alter table public.expenses
    add column if not exists last_paid_period text check (last_paid_period is null or last_paid_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    add column if not exists paid_by_name text check (paid_by_name is null or char_length(paid_by_name) <= 80),
    add column if not exists paid_at timestamptz;

create index if not exists idx_expenses_recurring_paid_period
    on public.expenses (user_id, is_recurring, last_paid_period)
    where deleted_at is null and is_recurring = true;

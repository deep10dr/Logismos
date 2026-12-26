-- =============================================================================
-- Logismos Expense Monitor — Personal Mode, Private Salaries & Investment Returns
-- Strict Privacy: Personal expenses & monthly salaries are visible ONLY to their
-- owner (auth.uid() = user_id). Even Admin cannot read another user's salary or
-- personal expenses. Guests are blocked from personal mode & salaries.
-- =============================================================================

-- 1. Non-guest helper in non-exposed private schema
create or replace function private.is_non_guest()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.user_profiles p
        where p.id = (select auth.uid())
          and p.role in ('admin', 'member')
    );
$$;

revoke all on function private.is_non_guest() from public, anon;
grant execute on function private.is_non_guest() to authenticated;

-- 2. Extend expenses with 'personal' visibility & investment return fields
alter table public.expenses drop constraint if exists expenses_visibility_check;
alter table public.expenses
    add constraint expenses_visibility_check
    check (visibility in ('family', 'admin_only', 'guest_summary', 'personal'));

alter table public.expenses
    add column if not exists entry_type text not null default 'expense'
        check (entry_type in ('expense', 'investment')),
    add column if not exists interest_rate numeric(6, 3)
        check (interest_rate is null or (interest_rate >= 0 and interest_rate <= 100)),
    add column if not exists tenure_months integer
        check (tenure_months is null or tenure_months between 1 and 600),
    add column if not exists compounding text
        check (compounding is null or compounding in ('monthly', 'quarterly', 'yearly', 'simple', 'chit_dividend')),
    add column if not exists expected_return numeric(14, 2)
        check (expected_return is null or (expected_return >= 0 and expected_return <= 999999999.99));

create index if not exists idx_expenses_user_visibility
    on public.expenses (user_id, visibility)
    where deleted_at is null;

create index if not exists idx_expenses_entry_type
    on public.expenses (user_id, entry_type)
    where deleted_at is null and entry_type = 'investment';

-- Flag existing FD & Chit Fund rows as investment entries (no fake rates added)
update public.expenses
   set entry_type = 'investment',
       compounding = case
           when lower(category_name) = 'fd' then 'quarterly'
           when lower(category_name) = 'chit fund' then 'chit_dividend'
           else compounding
       end
 where lower(category_name) in ('fd', 'chit fund')
   and entry_type = 'expense';

-- Tighten expenses RLS policies: 'personal' is strictly owner-only; guests cannot write
drop policy if exists "expenses_select_rbac" on public.expenses;
create policy "expenses_select_rbac" on public.expenses
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or (visibility in ('family', 'guest_summary') and deleted_at is null and private.get_member_role(user_id) = 'member')
        or (visibility = 'guest_summary' and deleted_at is null and private.get_member_role(user_id) = 'guest')
    );

drop policy if exists "expenses_insert_rbac" on public.expenses;
create policy "expenses_insert_rbac" on public.expenses
    for insert to authenticated
    with check (
        ((select auth.uid()) = user_id and (select private.is_non_guest()))
        or (visibility in ('family', 'guest_summary') and private.get_member_role(user_id) = 'member')
    );

drop policy if exists "expenses_update_rbac" on public.expenses;
create policy "expenses_update_rbac" on public.expenses
    for update to authenticated
    using (
        ((select auth.uid()) = user_id and (select private.is_non_guest()))
        or (visibility in ('family', 'guest_summary') and deleted_at is null and private.get_member_role(user_id) = 'member')
    )
    with check (
        ((select auth.uid()) = user_id and (select private.is_non_guest()))
        or (visibility in ('family', 'guest_summary') and private.get_member_role(user_id) = 'member')
    );

drop policy if exists "expenses_delete_admin" on public.expenses;
create policy "expenses_delete_admin" on public.expenses
    for delete to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()));

-- 3. Private Monthly Income / Salary table (visible ONLY to owner — NEVER Admin)
create table if not exists public.monthly_incomes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    salary_amount numeric(14, 2) not null default 0 check (salary_amount >= 0 and salary_amount <= 99999999.99),
    other_income numeric(14, 2) not null default 0 check (other_income >= 0 and other_income <= 99999999.99),
    currency text not null default 'INR' check (currency in ('USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'SGD')),
    notes text not null default '' check (char_length(notes) <= 500),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, period)
);

create index if not exists idx_monthly_incomes_user_period
    on public.monthly_incomes (user_id, period desc);

create or replace function public.handle_income_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
    new.updated_at := now();
    new.user_id := old.user_id;
    return new;
end;
$$;

revoke all on function public.handle_income_before_update() from public, anon, authenticated;

drop trigger if exists trg_monthly_incomes_before_update on public.monthly_incomes;
create trigger trg_monthly_incomes_before_update
    before update on public.monthly_incomes
    for each row execute function public.handle_income_before_update();

alter table public.monthly_incomes enable row level security;
alter table public.monthly_incomes force row level security;

revoke all on table public.monthly_incomes from anon, authenticated;
grant select, insert, update, delete on table public.monthly_incomes to authenticated;

drop policy if exists "incomes_select_self_only" on public.monthly_incomes;
create policy "incomes_select_self_only" on public.monthly_incomes
    for select to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()));

drop policy if exists "incomes_insert_self_only" on public.monthly_incomes;
create policy "incomes_insert_self_only" on public.monthly_incomes
    for insert to authenticated
    with check ((select auth.uid()) = user_id and (select private.is_non_guest()));

drop policy if exists "incomes_update_self_only" on public.monthly_incomes;
create policy "incomes_update_self_only" on public.monthly_incomes
    for update to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()))
    with check ((select auth.uid()) = user_id and (select private.is_non_guest()));

drop policy if exists "incomes_delete_self_only" on public.monthly_incomes;
create policy "incomes_delete_self_only" on public.monthly_incomes
    for delete to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()));

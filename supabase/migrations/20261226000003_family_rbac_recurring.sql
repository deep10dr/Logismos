-- =============================================================================
-- Logismos Expense Monitor — Family Members, Contributors, Recurring Bills & RBAC
-- Roles: admin (full access), member (home member — family ledger), guest (read-only summary)
-- =============================================================================

-- 1. Add role column to user_profiles (not writable by authenticated via column-level grants)
alter table public.user_profiles
    add column if not exists role text not null default 'admin'
    check (role in ('admin', 'member', 'guest'));

-- 2. Family Members table
create table if not exists public.family_members (
    id uuid primary key default gen_random_uuid(),
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    member_user_id uuid references auth.users(id) on delete set null,
    display_name text not null check (char_length(trim(display_name)) between 1 and 80),
    relation text not null default 'Family' check (char_length(relation) <= 40),
    email text not null default '' check (char_length(email) <= 254),
    role text not null default 'member' check (role in ('admin', 'member', 'guest')),
    avatar_color text not null default '#00b386' check (avatar_color ~ '^#[0-9a-fA-F]{6}$'),
    created_at timestamptz not null default now()
);

create index if not exists idx_family_members_owner
    on public.family_members (owner_user_id, created_at asc);

create index if not exists idx_family_members_member_user_id
    on public.family_members (member_user_id)
    where member_user_id is not null;

create index if not exists idx_family_members_owner_email_ci
    on public.family_members (owner_user_id, lower(email))
    where email <> '';

-- 3. Extend expenses with contributor, recurring, visibility & household payment methods
alter table public.expenses
    add column if not exists contributor_id uuid references public.family_members(id) on delete set null,
    add column if not exists contributor_name text not null default 'Self' check (char_length(contributor_name) <= 80),
    add column if not exists is_recurring boolean not null default false,
    add column if not exists recurring_frequency text check (recurring_frequency is null or recurring_frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
    add column if not exists due_day integer check (due_day is null or due_day between 1 and 31),
    add column if not exists visibility text not null default 'family' check (visibility in ('family', 'admin_only', 'guest_summary'));

create index if not exists idx_expenses_contributor_id
    on public.expenses (contributor_id)
    where contributor_id is not null;

-- Update payment_method constraint to include credit_card, debit_card, cash (hand money), etc.
alter table public.expenses drop constraint if exists expenses_payment_method_check;
alter table public.expenses
    add constraint expenses_payment_method_check
    check (payment_method in ('credit_card', 'debit_card', 'cash', 'upi', 'bank_transfer', 'wallet', 'other', 'card'));

alter table public.expenses alter column payment_method set default 'debit_card';

-- 4. RBAC Helper Function in non-exposed private schema (not reachable via /rest/v1/rpc)
create or replace function private.get_member_role(p_owner_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when (select auth.uid()) is null then null
        when (select auth.uid()) = p_owner_id then 'admin'
        else (
            select fm.role
            from public.family_members fm
            where fm.owner_user_id = p_owner_id
              and (
                  fm.member_user_id = (select auth.uid())
                  or (
                      fm.email <> ''
                      and coalesce((select auth.jwt()) ->> 'email', '') <> ''
                      and lower(fm.email) = lower((select auth.jwt()) ->> 'email')
                  )
              )
            limit 1
        )
    end;
$$;

grant usage on schema private to authenticated;
revoke all on function private.get_member_role(uuid) from public, anon;
grant execute on function private.get_member_role(uuid) to authenticated;

-- 5. RLS & Least-Privilege Grants for family_members
alter table public.family_members enable row level security;
alter table public.family_members force row level security;

revoke all on table public.family_members from anon, authenticated;
grant select, insert, update, delete on table public.family_members to authenticated;

drop policy if exists "family_select_authorized" on public.family_members;
create policy "family_select_authorized" on public.family_members
    for select to authenticated
    using (
        (select auth.uid()) = owner_user_id
        or private.get_member_role(owner_user_id) in ('admin', 'member')
        or member_user_id = (select auth.uid())
        or (
            email <> ''
            and coalesce((select auth.jwt()) ->> 'email', '') <> ''
            and lower(email) = lower((select auth.jwt()) ->> 'email')
        )
    );

drop policy if exists "family_insert_admin" on public.family_members;
create policy "family_insert_admin" on public.family_members
    for insert to authenticated
    with check ((select auth.uid()) = owner_user_id);

drop policy if exists "family_update_admin" on public.family_members;
create policy "family_update_admin" on public.family_members
    for update to authenticated
    using ((select auth.uid()) = owner_user_id)
    with check ((select auth.uid()) = owner_user_id);

drop policy if exists "family_delete_admin" on public.family_members;
create policy "family_delete_admin" on public.family_members
    for delete to authenticated
    using ((select auth.uid()) = owner_user_id);

-- Allow authorized household members and guests to read shared category definitions
drop policy if exists "categories_select_own" on public.categories;
drop policy if exists "categories_select_rbac" on public.categories;
create policy "categories_select_rbac" on public.categories
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or private.get_member_role(user_id) in ('admin', 'member', 'guest')
    );

-- 6. Role-Scoped RLS Policies for expenses (Each role sees ONLY authorized rows!)
drop policy if exists "expenses_select_own" on public.expenses;
drop policy if exists "expenses_select_rbac" on public.expenses;
create policy "expenses_select_rbac" on public.expenses
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or (private.get_member_role(user_id) = 'member' and visibility in ('family', 'guest_summary') and deleted_at is null)
        or (private.get_member_role(user_id) = 'guest' and visibility = 'guest_summary' and deleted_at is null)
    );

drop policy if exists "expenses_insert_own" on public.expenses;
drop policy if exists "expenses_insert_rbac" on public.expenses;
create policy "expenses_insert_rbac" on public.expenses
    for insert to authenticated
    with check (
        (select auth.uid()) = user_id
        or (private.get_member_role(user_id) = 'member' and visibility in ('family', 'guest_summary'))
    );

drop policy if exists "expenses_update_own" on public.expenses;
drop policy if exists "expenses_update_rbac" on public.expenses;
create policy "expenses_update_rbac" on public.expenses
    for update to authenticated
    using (
        (select auth.uid()) = user_id
        or (private.get_member_role(user_id) = 'member' and visibility in ('family', 'guest_summary') and deleted_at is null)
    )
    with check (
        (select auth.uid()) = user_id
        or (private.get_member_role(user_id) = 'member' and visibility in ('family', 'guest_summary'))
    );

-- Only admin can permanently delete rows
drop policy if exists "expenses_delete_own" on public.expenses;
drop policy if exists "expenses_delete_admin" on public.expenses;
create policy "expenses_delete_admin" on public.expenses
    for delete to authenticated
    using ((select auth.uid()) = user_id);

-- 7. Update audit log policy: only Admin sees the immutable audit trail
drop policy if exists "audit_select_own" on public.expense_audit_log;
drop policy if exists "audit_select_admin" on public.expense_audit_log;
create policy "audit_select_admin" on public.expense_audit_log
    for select to authenticated
    using ((select auth.uid()) = user_id);

-- 8. Quarterly comparison RPC (this year vs previous year; relies on RLS)
create or replace function public.get_quarterly_comparison(p_year integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    with quarters as (
        select generate_series(1, 4) as q
    ),
    cur_year as (
        select extract(quarter from expense_date)::int as q, round(sum(amount), 2) as total
        from public.expenses
        where deleted_at is null and extract(year from expense_date)::int = p_year
        group by 1
    ),
    prev_year as (
        select extract(quarter from expense_date)::int as q, round(sum(amount), 2) as total
        from public.expenses
        where deleted_at is null and extract(year from expense_date)::int = p_year - 1
        group by 1
    )
    select jsonb_agg(
        jsonb_build_object(
            'quarter', 'Q' || q.q,
            'current_year', coalesce(c.total, 0),
            'previous_year', coalesce(p.total, 0)
        )
        order by q.q
    )
    from quarters q
    left join cur_year c on c.q = q.q
    left join prev_year p on p.q = q.q;
$$;

revoke all on function public.get_quarterly_comparison(integer) from public, anon;
grant execute on function public.get_quarterly_comparison(integer) to authenticated;

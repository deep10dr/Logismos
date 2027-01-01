-- =============================================================================
-- Logismos Expense Monitor — Combined Ordered Migrations (1–4)
-- Matches the hardened migrations applied to Supabase Postgres 17.
-- =============================================================================

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 1: 20261226000001_init_expense_monitor.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.user_profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    display_name text not null default '' check (char_length(display_name) <= 80),
    currency text not null default 'USD' check (currency in ('USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'SGD')),
    monthly_budget numeric(14, 2) not null default 3500.00 check (monthly_budget >= 0 and monthly_budget <= 99999999.99),
    retention_days integer not null default 30 check (retention_days between 7 and 365),
    theme text not null default 'dark' check (theme in ('light', 'dark', 'system')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.categories (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null check (char_length(trim(name)) between 1 and 40),
    color text not null default '#00b386' check (color ~ '^#[0-9a-fA-F]{6}$'),
    icon text not null default 'tag' check (char_length(icon) between 1 and 32),
    monthly_limit numeric(14, 2) check (monthly_limit is null or (monthly_limit >= 0 and monthly_limit <= 99999999.99)),
    is_default boolean not null default false,
    created_at timestamptz not null default now()
);

create unique index if not exists idx_categories_user_name_ci
    on public.categories (user_id, lower(name));

create table if not exists public.expenses (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    category_id uuid references public.categories(id) on delete set null,
    category_name text not null default 'Uncategorized' check (char_length(trim(category_name)) between 1 and 40),
    title text not null check (char_length(trim(title)) between 1 and 120),
    merchant text not null default '' check (char_length(merchant) <= 80),
    amount numeric(14, 2) not null check (amount > 0 and amount <= 99999999.99),
    currency text not null default 'USD' check (currency in ('USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'SGD')),
    expense_date date not null default current_date,
    payment_method text not null default 'card' check (payment_method in ('card', 'bank_transfer', 'cash', 'upi', 'wallet', 'other')),
    status text not null default 'cleared' check (status in ('cleared', 'pending', 'reimbursable')),
    notes text not null default '' check (char_length(notes) <= 1000),
    tags text[] not null default '{}',
    idempotency_key uuid,
    version integer not null default 1 check (version >= 1),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    deleted_at timestamptz
);

create index if not exists idx_expenses_user_active_date
    on public.expenses (user_id, expense_date desc, created_at desc)
    where deleted_at is null;

create index if not exists idx_expenses_user_deleted
    on public.expenses (user_id, deleted_at desc)
    where deleted_at is not null;

create unique index if not exists idx_expenses_user_idempotency
    on public.expenses (user_id, idempotency_key)
    where idempotency_key is not null;

create index if not exists idx_expenses_user_category
    on public.expenses (user_id, category_id)
    where deleted_at is null;

create index if not exists idx_expenses_category_id
    on public.expenses (category_id)
    where category_id is not null;

create table if not exists public.expense_audit_log (
    id bigint generated always as identity primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    expense_id uuid not null,
    action text not null check (action in ('CREATE', 'UPDATE', 'SOFT_DELETE', 'RESTORE', 'HARD_DELETE')),
    old_data jsonb,
    new_data jsonb,
    actor_id uuid,
    created_at timestamptz not null default now()
);

create index if not exists idx_audit_user_created
    on public.expense_audit_log (user_id, created_at desc);

create index if not exists idx_audit_expense_created
    on public.expense_audit_log (expense_id, created_at desc);

create or replace function public.handle_profile_updated()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

revoke all on function public.handle_profile_updated() from public, anon, authenticated;

drop trigger if exists trg_user_profiles_updated on public.user_profiles;
create trigger trg_user_profiles_updated
    before update on public.user_profiles
    for each row execute function public.handle_profile_updated();

create or replace function public.handle_expense_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
    new.updated_at := now();
    new.version := old.version + 1;
    new.user_id := old.user_id;
    return new;
end;
$$;

revoke all on function public.handle_expense_before_update() from public, anon, authenticated;

drop trigger if exists trg_expenses_before_update on public.expenses;
create trigger trg_expenses_before_update
    before update on public.expenses
    for each row execute function public.handle_expense_before_update();

create or replace function private.log_expense_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_action text;
    v_actor uuid;
begin
    v_actor := auth.uid();

    if (tg_op = 'INSERT') then
        insert into public.expense_audit_log (user_id, expense_id, action, old_data, new_data, actor_id)
        values (new.user_id, new.id, 'CREATE', null, to_jsonb(new), v_actor);
        return new;
    elsif (tg_op = 'UPDATE') then
        if (old.deleted_at is null and new.deleted_at is not null) then
            v_action := 'SOFT_DELETE';
        elsif (old.deleted_at is not null and new.deleted_at is null) then
            v_action := 'RESTORE';
        else
            v_action := 'UPDATE';
        end if;

        insert into public.expense_audit_log (user_id, expense_id, action, old_data, new_data, actor_id)
        values (new.user_id, new.id, v_action, to_jsonb(old), to_jsonb(new), v_actor);
        return new;
    elsif (tg_op = 'DELETE') then
        insert into public.expense_audit_log (user_id, expense_id, action, old_data, new_data, actor_id)
        values (old.user_id, old.id, 'HARD_DELETE', to_jsonb(old), null, v_actor);
        return old;
    end if;

    return null;
end;
$$;

revoke all on function private.log_expense_audit() from public, anon, authenticated;

drop trigger if exists trg_expenses_audit on public.expenses;
create trigger trg_expenses_audit
    after insert or update or delete on public.expenses
    for each row execute function private.log_expense_audit();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.user_profiles (id, display_name)
    values (
        new.id,
        left(
            coalesce(
                nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
                split_part(coalesce(new.email, ''), '@', 1),
                'Member'
            ),
            80
        )
    )
    on conflict (id) do nothing;

    insert into public.categories (user_id, name, color, icon, monthly_limit, is_default)
    values
        (new.id, 'Home Rent & EMI',     '#5367ff', 'home',           32000, true),
        (new.id, 'School & Education',  '#7c6cf0', 'graduation-cap', 12000, true),
        (new.id, 'Groceries & Food',    '#00b386', 'utensils',       14000, true),
        (new.id, 'Electricity & Bills', '#04a3b5', 'zap',            6500,  true),
        (new.id, 'Fuel & Transport',    '#e5a93c', 'car',            5500,  true),
        (new.id, 'Health & Medical',    '#2bbf9b', 'heart-pulse',    4000,  true),
        (new.id, 'Household Shopping',  '#eb5b3c', 'shopping-bag',   6000,  true),
        (new.id, 'Family Outings',      '#8892a6', 'ticket',         4000,  true)
    on conflict do nothing;

    return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function private.handle_new_user();

alter table public.user_profiles enable row level security;
alter table public.user_profiles force row level security;
alter table public.categories enable row level security;
alter table public.categories force row level security;
alter table public.expenses enable row level security;
alter table public.expenses force row level security;
alter table public.expense_audit_log enable row level security;
alter table public.expense_audit_log force row level security;

revoke all on table public.user_profiles from anon, authenticated;
grant select on table public.user_profiles to authenticated;
grant insert (id, display_name, currency, monthly_budget, retention_days, theme) on table public.user_profiles to authenticated;
grant update (display_name, currency, monthly_budget, retention_days, theme) on table public.user_profiles to authenticated;

revoke all on table public.categories from anon, authenticated;
grant select, insert, update, delete on table public.categories to authenticated;

revoke all on table public.expenses from anon, authenticated;
grant select, insert, update, delete on table public.expenses to authenticated;

revoke all on table public.expense_audit_log from anon, authenticated;
grant select on table public.expense_audit_log to authenticated;

drop policy if exists "profiles_select_own" on public.user_profiles;
create policy "profiles_select_own" on public.user_profiles
    for select to authenticated
    using ((select auth.uid()) = id);
drop policy if exists "profiles_insert_own" on public.user_profiles;
create policy "profiles_insert_own" on public.user_profiles
    for insert to authenticated
    with check ((select auth.uid()) = id);
drop policy if exists "profiles_update_own" on public.user_profiles;
create policy "profiles_update_own" on public.user_profiles
    for update to authenticated
    using ((select auth.uid()) = id)
    with check ((select auth.uid()) = id);

drop policy if exists "categories_insert_own" on public.categories;
create policy "categories_insert_own" on public.categories
    for insert to authenticated
    with check ((select auth.uid()) = user_id);
drop policy if exists "categories_update_own" on public.categories;
create policy "categories_update_own" on public.categories
    for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);
drop policy if exists "categories_delete_own" on public.categories;
create policy "categories_delete_own" on public.categories
    for delete to authenticated
    using ((select auth.uid()) = user_id);

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 2: 20261226000002_hardening_and_backup_views.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

create or replace function public.get_expense_summary(p_start date, p_end date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    with scoped as (
        select amount, category_name, expense_date, status
        from public.expenses
        where deleted_at is null
          and expense_date >= p_start
          and expense_date <= p_end
    ),
    by_cat as (
        select category_name, round(sum(amount), 2) as total, count(*) as count
        from scoped
        group by category_name
        order by total desc
    )
    select jsonb_build_object(
        'total', coalesce((select round(sum(amount), 2) from scoped), 0),
        'count', coalesce((select count(*) from scoped), 0),
        'average', coalesce((select round(avg(amount), 2) from scoped), 0),
        'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category_name, 'total', total, 'count', count)) from by_cat), '[]'::jsonb)
    );
$$;

create or replace function public.export_user_snapshot()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select jsonb_build_object(
        'schema_version', 1,
        'exported_at', now(),
        'profile', (select to_jsonb(p) from public.user_profiles p where p.id = (select auth.uid())),
        'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at asc) from public.categories c where c.user_id = (select auth.uid())), '[]'::jsonb),
        'expenses', coalesce((select jsonb_agg(to_jsonb(e) order by e.expense_date desc, e.created_at desc) from public.expenses e where e.user_id = (select auth.uid())), '[]'::jsonb),
        'audit_log', coalesce((
            select jsonb_agg(to_jsonb(a) order by a.created_at desc)
            from (select * from public.expense_audit_log where user_id = (select auth.uid()) order by created_at desc limit 1000) a
        ), '[]'::jsonb)
    );
$$;

create or replace function public.purge_expired_soft_deletes()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_deleted integer := 0;
begin
    delete from public.expenses e
    using public.user_profiles p
    where e.user_id = p.id
      and e.deleted_at is not null
      and e.deleted_at < now() - make_interval(days => p.retention_days);
    get diagnostics v_deleted = row_count;
    return v_deleted;
end;
$$;

revoke all on function public.purge_expired_soft_deletes() from public, anon, authenticated;
grant execute on function public.purge_expired_soft_deletes() to service_role;

revoke all on function public.get_expense_summary(date, date) from public, anon;
grant execute on function public.get_expense_summary(date, date) to authenticated;

revoke all on function public.export_user_snapshot() from public, anon;
grant execute on function public.export_user_snapshot() to authenticated;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 3: 20261226000003_family_rbac_recurring.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

alter table public.user_profiles
    add column if not exists role text not null default 'admin'
    check (role in ('admin', 'member', 'guest'));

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

alter table public.expenses drop constraint if exists expenses_payment_method_check;
alter table public.expenses
    add constraint expenses_payment_method_check
    check (payment_method in ('credit_card', 'debit_card', 'cash', 'upi', 'bank_transfer', 'wallet', 'other', 'card'));

alter table public.expenses alter column payment_method set default 'debit_card';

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

drop policy if exists "categories_select_own" on public.categories;
drop policy if exists "categories_select_rbac" on public.categories;
create policy "categories_select_rbac" on public.categories
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or private.get_member_role(user_id) in ('admin', 'member', 'guest')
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

drop policy if exists "expenses_delete_own" on public.expenses;
drop policy if exists "expenses_delete_admin" on public.expenses;
create policy "expenses_delete_admin" on public.expenses
    for delete to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "audit_select_own" on public.expense_audit_log;
drop policy if exists "audit_select_admin" on public.expense_audit_log;
create policy "audit_select_admin" on public.expense_audit_log
    for select to authenticated
    using ((select auth.uid()) = user_id);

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

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 4: 20261226000004_recurring_payment_updates.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

alter table public.expenses
    add column if not exists last_paid_period text check (last_paid_period is null or last_paid_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    add column if not exists paid_by_name text check (paid_by_name is null or char_length(paid_by_name) <= 80),
    add column if not exists paid_at timestamptz;

create index if not exists idx_expenses_recurring_paid_period
    on public.expenses (user_id, is_recurring, last_paid_period)
    where deleted_at is null and is_recurring = true;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 5: 20261226000005_personal_finance_and_returns.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 6: 20261226000006_subcategories.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

create table if not exists public.subcategories (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    category_id uuid not null references public.categories(id) on delete cascade,
    name text not null check (char_length(trim(name)) between 1 and 40),
    created_at timestamptz not null default now()
);

create unique index if not exists idx_subcategories_category_name_ci
    on public.subcategories (category_id, lower(name));

create index if not exists idx_subcategories_user_id
    on public.subcategories (user_id);

alter table public.expenses
    add column if not exists subcategory_id uuid references public.subcategories(id) on delete set null,
    add column if not exists subcategory_name text check (subcategory_name is null or char_length(trim(subcategory_name)) between 1 and 40);

create index if not exists idx_expenses_subcategory_id
    on public.expenses (subcategory_id)
    where subcategory_id is not null;

alter table public.subcategories enable row level security;
alter table public.subcategories force row level security;

revoke all on table public.subcategories from anon, authenticated;
grant select, insert, update, delete on table public.subcategories to authenticated;

drop policy if exists "subcategories_select_rbac" on public.subcategories;
create policy "subcategories_select_rbac" on public.subcategories
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or private.get_member_role(user_id) in ('admin', 'member', 'guest')
    );

drop policy if exists "subcategories_insert_owner" on public.subcategories;
create policy "subcategories_insert_owner" on public.subcategories
    for insert to authenticated
    with check ((select auth.uid()) = user_id and (select private.is_non_guest()));

drop policy if exists "subcategories_update_owner" on public.subcategories;
create policy "subcategories_update_owner" on public.subcategories
    for update to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()))
    with check ((select auth.uid()) = user_id and (select private.is_non_guest()));

drop policy if exists "subcategories_delete_owner" on public.subcategories;
create policy "subcategories_delete_owner" on public.subcategories
    for delete to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()));


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 7: 20270101000001_money_manager_features.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- Money Manager features: Calendar day memos & per-month/scope budget targets

create or replace function private.is_admin()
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
          and p.role = 'admin'
    );
$$;

revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create table if not exists public.day_memos (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    memo_date date not null,
    visibility text not null default 'family' check (visibility in ('family', 'personal')),
    note text not null check (char_length(trim(note)) between 1 and 500),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, memo_date, visibility)
);

create index if not exists idx_day_memos_date
    on public.day_memos (memo_date desc);

create index if not exists idx_day_memos_user_date
    on public.day_memos (user_id, memo_date desc);

create or replace function public.handle_day_memo_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
    new.updated_at := now();
    new.user_id := old.user_id;
    new.visibility := old.visibility;
    new.memo_date := old.memo_date;
    return new;
end;
$$;

revoke all on function public.handle_day_memo_before_update() from public, anon, authenticated;

drop trigger if exists trg_day_memos_before_update on public.day_memos;
create trigger trg_day_memos_before_update
    before update on public.day_memos
    for each row execute function public.handle_day_memo_before_update();

alter table public.day_memos enable row level security;
alter table public.day_memos force row level security;

revoke all on table public.day_memos from anon, authenticated;
grant select, insert, update, delete on table public.day_memos to authenticated;

drop policy if exists "day_memos_select_rbac" on public.day_memos;
create policy "day_memos_select_rbac" on public.day_memos
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or (
            visibility = 'family'
            and private.get_member_role(user_id) in ('admin', 'member', 'guest')
        )
    );

drop policy if exists "day_memos_insert_owner" on public.day_memos;
create policy "day_memos_insert_owner" on public.day_memos
    for insert to authenticated
    with check (
        (select auth.uid()) = user_id
        and (select private.is_non_guest())
    );

drop policy if exists "day_memos_update_owner" on public.day_memos;
create policy "day_memos_update_owner" on public.day_memos
    for update to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()))
    with check ((select auth.uid()) = user_id and (select private.is_non_guest()));

drop policy if exists "day_memos_delete_owner" on public.day_memos;
create policy "day_memos_delete_owner" on public.day_memos
    for delete to authenticated
    using ((select auth.uid()) = user_id and (select private.is_non_guest()));

create table if not exists public.budget_targets (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    visibility text not null default 'family' check (visibility in ('family', 'personal')),
    category_id uuid references public.categories(id) on delete cascade,
    amount numeric(14, 2) not null check (amount >= 0 and amount <= 99999999.99),
    notes text not null default '' check (char_length(notes) <= 240),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique nulls not distinct (user_id, period, visibility, category_id)
);

create index if not exists idx_budget_targets_user_period
    on public.budget_targets (user_id, period desc, visibility);

create index if not exists idx_budget_targets_category_id
    on public.budget_targets (category_id)
    where category_id is not null;

create or replace function public.handle_budget_target_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
    new.updated_at := now();
    new.user_id := old.user_id;
    new.period := old.period;
    new.visibility := old.visibility;
    return new;
end;
$$;

revoke all on function public.handle_budget_target_before_update() from public, anon, authenticated;

drop trigger if exists trg_budget_targets_before_update on public.budget_targets;
create trigger trg_budget_targets_before_update
    before update on public.budget_targets
    for each row execute function public.handle_budget_target_before_update();

alter table public.budget_targets enable row level security;
alter table public.budget_targets force row level security;

revoke all on table public.budget_targets from anon, authenticated;
grant select, insert, update, delete on table public.budget_targets to authenticated;

drop policy if exists "budget_targets_select_rbac" on public.budget_targets;
create policy "budget_targets_select_rbac" on public.budget_targets
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or (
            visibility = 'family'
            and private.get_member_role(user_id) in ('admin', 'member', 'guest')
        )
    );

drop policy if exists "budget_targets_insert_rbac" on public.budget_targets;
create policy "budget_targets_insert_rbac" on public.budget_targets
    for insert to authenticated
    with check (
        (select auth.uid()) = user_id
        and (
            (visibility = 'personal' and (select private.is_non_guest()))
            or (visibility = 'family' and (select private.is_admin()))
        )
    );

drop policy if exists "budget_targets_update_rbac" on public.budget_targets;
create policy "budget_targets_update_rbac" on public.budget_targets
    for update to authenticated
    using (
        (select auth.uid()) = user_id
        and (
            (visibility = 'personal' and (select private.is_non_guest()))
            or (visibility = 'family' and (select private.is_admin()))
        )
    )
    with check (
        (select auth.uid()) = user_id
        and (
            (visibility = 'personal' and (select private.is_non_guest()))
            or (visibility = 'family' and (select private.is_admin()))
        )
    );

drop policy if exists "budget_targets_delete_rbac" on public.budget_targets;
create policy "budget_targets_delete_rbac" on public.budget_targets
    for delete to authenticated
    using (
        (select auth.uid()) = user_id
        and (
            (visibility = 'personal' and (select private.is_non_guest()))
            or (visibility = 'family' and (select private.is_admin()))
        )
    );


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- MIGRATION 8: 20270101000002_money_manager_household_memos.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

create or replace function private.is_same_household(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select
        (select auth.uid()) is not null
        and (
            p_target_user_id = (select auth.uid())
            or private.get_member_role(p_target_user_id) in ('admin', 'member', 'guest')
            or exists (
                select 1
                from public.family_members fm
                where fm.owner_user_id = (select auth.uid())
                  and fm.member_user_id = p_target_user_id
            )
            or exists (
                select 1
                from public.family_members me
                join public.family_members other
                  on other.owner_user_id = me.owner_user_id
                where (
                    me.member_user_id = (select auth.uid())
                    or (
                        me.email <> ''
                        and coalesce((select auth.jwt()) ->> 'email', '') <> ''
                        and lower(me.email) = lower((select auth.jwt()) ->> 'email')
                    )
                )
                  and other.member_user_id = p_target_user_id
            )
        );
$$;

revoke all on function private.is_same_household(uuid) from public, anon;
grant execute on function private.is_same_household(uuid) to authenticated;

drop policy if exists "day_memos_select_rbac" on public.day_memos;
create policy "day_memos_select_rbac" on public.day_memos
    for select to authenticated
    using (
        (select auth.uid()) = user_id
        or (
            visibility = 'family'
            and private.is_same_household(user_id)
        )
    );

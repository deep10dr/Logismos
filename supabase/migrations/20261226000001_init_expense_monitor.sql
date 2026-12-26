-- =============================================================================
-- Logismos Expense Monitor — Initial Schema, RLS, Audit Log & Redundancy
-- Priority 1: Security (RLS FORCE, explicit grants, TO authenticated, initplan)
-- Priority 2: Redundancy (Soft delete, idempotency keys, version OCC, audit)
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. User Profiles (extends auth.users)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 2. Categories
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 3. Expenses (with soft-delete, idempotency_key, and optimistic version)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 4. Immutable Audit Log (Append-Only — No client UPDATE/DELETE/INSERT)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 5. Triggers: updated_at, optimistic version bump, audit logging, signup seed
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 6. Row Level Security (ENABLE + FORCE) & Least-Privilege Grants
-- -----------------------------------------------------------------------------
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

-- user_profiles policies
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

-- categories policies
drop policy if exists "categories_select_own" on public.categories;
create policy "categories_select_own" on public.categories
    for select to authenticated
    using ((select auth.uid()) = user_id);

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

-- expenses policies
drop policy if exists "expenses_select_own" on public.expenses;
create policy "expenses_select_own" on public.expenses
    for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "expenses_insert_own" on public.expenses;
create policy "expenses_insert_own" on public.expenses
    for insert to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "expenses_update_own" on public.expenses;
create policy "expenses_update_own" on public.expenses
    for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

drop policy if exists "expenses_delete_own" on public.expenses;
create policy "expenses_delete_own" on public.expenses
    for delete to authenticated
    using ((select auth.uid()) = user_id);

-- expense_audit_log policies (READ-ONLY for owner; immutable from client)
drop policy if exists "audit_select_own" on public.expense_audit_log;
create policy "audit_select_own" on public.expense_audit_log
    for select to authenticated
    using ((select auth.uid()) = user_id);

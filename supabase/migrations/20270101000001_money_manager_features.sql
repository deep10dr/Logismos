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

-- 1. Daily calendar memos (Family readable by household; Personal strictly owner-only even from Admin)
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

-- 2. Monthly & per-category budget targets (overall target uses category_id IS NULL)
-- Family targets: household-readable, Admin-writable. Personal targets: strictly owner-only even from Admin.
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

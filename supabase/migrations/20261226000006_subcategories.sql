-- =============================================================================
-- Logismos Expense Monitor — Subcategories (Hierarchical Taxonomy)
-- =============================================================================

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

-- RLS (ENABLE + FORCE) & least-privilege grants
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

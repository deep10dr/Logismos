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

-- =============================================================================
-- Logismos Expense Monitor — Server-Side Aggregations, Retention & Backups
-- =============================================================================

-- Server-side summary RPC (relies on RLS via SECURITY INVOKER)
create or replace function public.get_expense_summary(
    p_start date,
    p_end date
)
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

-- Portable user backup snapshot RPC for Redundancy export/restore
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
        'profile', (
            select to_jsonb(p)
            from public.user_profiles p
            where p.id = (select auth.uid())
        ),
        'categories', coalesce((
            select jsonb_agg(to_jsonb(c) order by c.created_at asc)
            from public.categories c
            where c.user_id = (select auth.uid())
        ), '[]'::jsonb),
        'expenses', coalesce((
            select jsonb_agg(to_jsonb(e) order by e.expense_date desc, e.created_at desc)
            from public.expenses e
            where e.user_id = (select auth.uid())
        ), '[]'::jsonb),
        'audit_log', coalesce((
            select jsonb_agg(to_jsonb(a) order by a.created_at desc)
            from (
                select * from public.expense_audit_log
                where user_id = (select auth.uid())
                order by created_at desc
                limit 1000
            ) a
        ), '[]'::jsonb)
    );
$$;

-- Scheduled purge of soft-deleted records past each user's retention_days.
-- Invoke from pg_cron or a secured Supabase Edge Function with service role.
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

-- Lock down execute permissions strictly
revoke all on function public.purge_expired_soft_deletes() from public, anon, authenticated;
grant execute on function public.purge_expired_soft_deletes() to service_role;

revoke all on function public.get_expense_summary(date, date) from public, anon;
grant execute on function public.get_expense_summary(date, date) to authenticated;

revoke all on function public.export_user_snapshot() from public, anon;
grant execute on function public.export_user_snapshot() to authenticated;

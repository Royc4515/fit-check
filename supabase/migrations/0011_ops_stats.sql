-- ops_stats: usage numbers for Roy's central dashboard (ops-hub), in the ops-stats v1 contract.
-- Read-only. Runs only as service_role (from the ops-stats Edge Function): it returns every user's
-- email, so anon and authenticated are denied. Days are Israeli calendar days, both ends inclusive.
-- AI budget percentages are added by the Edge Function from _shared/ai/budget.ts, the one place the
-- caps live, so they are not repeated here.
create or replace function public.ops_stats(p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = public, auth
as $$
with
b as (
  select (p_from::timestamp at time zone 'Asia/Jerusalem') as s,
         ((p_to + 1)::timestamp at time zone 'Asia/Jerusalem') as e,
         ((p_from - (p_to - p_from + 1))::timestamp at time zone 'Asia/Jerusalem') as ps
),
activity as (
  select user_id, created_at as at from items
  union all select user_id, created_at from outfits
  union all select user_id, created_at from wears
  union all select user_id, created_at from ai_calls where user_id is not null
),
last_active as (
  select u.id, greatest(u.last_sign_in_at, max(a.at)) as at
    from auth.users u left join activity a on a.user_id = u.id
   group by u.id, u.last_sign_in_at
),
k as (
  select
    (select count(*) from auth.users) as users_total,
    (select count(*) from auth.users, b where created_at >= b.s and created_at < b.e) as users_new,
    (select count(*) from auth.users, b where created_at >= b.ps and created_at < b.s) as users_new_prev,
    (select count(distinct user_id) from activity, b where at >= b.s and at < b.e) as active,
    (select count(distinct user_id) from activity, b where at >= b.ps and at < b.s) as active_prev,
    (select count(*) from items, b where created_at >= b.s and created_at < b.e) as items,
    (select count(*) from items, b where created_at >= b.ps and created_at < b.s) as items_prev,
    (select count(*) from items where status = 'active') as items_active,
    (select count(*) from outfits, b where created_at >= b.s and created_at < b.e) as outfits,
    (select count(*) from outfits, b where created_at >= b.ps and created_at < b.s) as outfits_prev,
    (select count(*) from wears, b where created_at >= b.s and created_at < b.e) as wears,
    (select count(*) from wears, b where created_at >= b.ps and created_at < b.s) as wears_prev,
    (select count(*) from ai_calls, b where created_at >= b.s and created_at < b.e) as ai_calls,
    (select count(*) from ai_calls, b where created_at >= b.s and created_at < b.e and not ok) as ai_failed,
    (select coalesce(sum(cost_usd), 0) from ai_calls, b where created_at >= b.s and created_at < b.e) as ai_usd,
    (select coalesce(sum(cost_usd), 0) from ai_calls, b where created_at >= b.ps and created_at < b.s) as ai_usd_prev,
    (select count(*) from referrals, b where created_at >= b.s and created_at < b.e) as referrals,
    (select count(*) from contact_requests where handled_at is null) as contacts_open
)
select jsonb_build_object(
  'version', 1,
  'kpis', jsonb_build_array(
    jsonb_build_object('key', 'items', 'label', 'פריטים שנוספו', 'value', k.items, 'previous', k.items_prev),
    jsonb_build_object('key', 'items_active', 'label', 'פריטים בארונות (סה"כ)', 'value', k.items_active),
    jsonb_build_object('key', 'outfits', 'label', 'לבושים שנוצרו', 'value', k.outfits, 'previous', k.outfits_prev),
    jsonb_build_object('key', 'wears', 'label', 'לבושים שנלבשו (נרשמו)', 'value', k.wears, 'previous', k.wears_prev),
    jsonb_build_object('key', 'ai_calls', 'label', 'קריאות AI', 'value', k.ai_calls),
    jsonb_build_object('key', 'ai_usd', 'label', 'עלות AI בתקופה', 'value', round(k.ai_usd, 2), 'previous', round(k.ai_usd_prev, 2), 'format', 'usd'),
    jsonb_build_object('key', 'referrals', 'label', 'הצטרפו בהזמנה', 'value', k.referrals)
  ),
  'users', jsonb_build_object(
    'total', k.users_total,
    'newInPeriod', k.users_new,
    'previousNew', k.users_new_prev,
    'activeInPeriod', k.active,
    'previousActive', k.active_prev,
    'recent', coalesce((
      select jsonb_agg(r order by r->>'lastActiveAt' desc nulls last)
        from (
          select jsonb_build_object(
                   'id', u.id,
                   'email', u.email,
                   'name', u.raw_user_meta_data->>'full_name',
                   'createdAt', u.created_at,
                   'lastActiveAt', la.at,
                   'detail', concat(
                     (select count(*) from items i where i.user_id = u.id and i.status = 'active'), ' פריטים · ',
                     (select count(*) from wears w where w.user_id = u.id), ' לבישות')
                 ) as r
            from auth.users u
            join last_active la on la.id = u.id
           order by la.at desc nulls last
           limit 50
        ) x), '[]'::jsonb)
  ),
  'lists', jsonb_build_array(
    jsonb_build_object('key', 'ai_tasks', 'title', 'קריאות AI לפי משימה', 'items', coalesce((
      select jsonb_agg(jsonb_build_object('label', task, 'count', n) order by n desc)
        from (select coalesce(task, model) as task, count(*) n from ai_calls, b
               where created_at >= b.s and created_at < b.e group by 1 order by 2 desc limit 10) t), '[]'::jsonb)),
    jsonb_build_object('key', 'outfit_sources', 'title', 'מקור הלבושים', 'items', coalesce((
      select jsonb_agg(jsonb_build_object('label', source, 'count', n) order by n desc)
        from (select source::text, count(*) n from outfits, b
               where created_at >= b.s and created_at < b.e group by 1) t), '[]'::jsonb))
  ),
  'alerts', (
    select coalesce(jsonb_agg(a), '[]'::jsonb) from (
      select jsonb_build_object('level', 'warn', 'text',
               concat(k.ai_failed, ' מתוך ', k.ai_calls, ' קריאות AI נכשלו בתקופה.')) a
       where k.ai_calls >= 10 and k.ai_failed * 5 > k.ai_calls
      union all
      select jsonb_build_object('level', 'info', 'text', concat(k.contacts_open, ' פניות ממשתמשים מחכות לטיפול.'))
       where k.contacts_open > 0
    ) x
  )
)
from k;
$$;

revoke all on function public.ops_stats(date, date) from public, anon, authenticated;
grant execute on function public.ops_stats(date, date) to service_role;

-- KFTCG Singles: a read-only overview of every vendor, for the site owner only (the "All vendors" tab on vendor.html).
-- Run after open.sql (it reads the open cards tables):  npx supabase db query --remote=<ref> -f singles/admin.sql --yes   (safe to run again)

-- Who may see it. RLS on and no policies or grants: only the function below reads it, and only this file or the dashboard changes it.
create table if not exists admins (user_id uuid primary key references auth.users on delete cascade);
alter table admins enable row level security;
revoke all on admins from anon, authenticated;
insert into admins select user_id from vendor_members where vendor_id = 'kftcg' on conflict do nothing;

-- Null for anyone who isn't an admin. Never returns the Discord webhook, the sheet key or request codes. Notes only while a request is ongoing.
create or replace function admin_vendors() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from admins where user_id = auth.uid()) then (
    select coalesce(jsonb_agg(to_jsonb(v) - 'notify_discord' || jsonb_build_object(
      'discord_set', v.notify_discord is not null,
      'sheet_set', exists (select 1 from vendor_sync s where s.vendor_id = v.id),
      'signins', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'last', u.last_sign_in_at) order by u.email), '[]') from vendor_members m join auth.users u on u.id = m.user_id where m.vendor_id = v.id),
      'showcase', (select count(*) from vendor_stock s where s.vendor_id = v.id and s.added),
      'outs', (select count(*) from vendor_stock s where s.vendor_id = v.id and s.out),
      'buy_list', (select count(*) from buy_list_items b where b.vendor_id = v.id),
      'rules', (select count(*) from buy_rules r where r.vendor_id = v.id and r.enabled),
      'last_request', (select max(created_at) from orders o where o.vendor_id = v.id and o.kind = 'request'),
      'requests', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from orders o where o.vendor_id = v.id and o.kind = 'request' group by status) x),
      'sells', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from orders o where o.vendor_id = v.id and o.kind = 'sell' group by status) x),
      -- Every request, for the owner to follow up and see what was out of stock. No code (it lets anyone act as the player) or email, and notes only while it's ongoing.
      -- shortcut: sends them all each time, add a date limit once there are thousands.
      'reqs', (select coalesce(jsonb_agg(to_jsonb(o) - 'code' || case when o.status = 'open' or offers_open(o) then '{}' else '{"note": null, "vendor_note": null}'::jsonb end || jsonb_build_object(
        'seeking', offers_open(o), 'offers', (select count(*) from open_offers f where f.code = o.code), 'order_lines',
        (select coalesce(jsonb_agg(to_jsonb(l) - 'code' order by l.n), '[]') from order_lines l where l.code = o.code)) order by o.event_date, o.created_at), '[]') from orders o where o.vendor_id = v.id and o.kind = 'request'),
      -- What players paid, or the estimate when the vendor didn't enter it (same as vendor_history).
      'sold', (select coalesce(sum(coalesce(o.paid, (select sum(l.est * line_have(l)) from order_lines l where l.code = o.code))), 0) from orders o where o.vendor_id = v.id and o.kind = 'request' and o.status = 'done')
    ) order by v.name), '[]') from vendors v) end $$;
revoke all on function admin_vendors() from public, anon;
grant execute on function admin_vendors() to authenticated;

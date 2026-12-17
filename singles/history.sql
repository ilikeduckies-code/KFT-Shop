-- KFT Singles: what a vendor records when closing a request, and a feed of closed requests for the vendor's own sales sheet.
-- Run after schema.sql and alerts.sql:  npx supabase db query --remote=<ref> -f singles/history.sql --yes   (safe to run again)
-- Give a vendor a sheet key (Kung Fu Tea only; the key goes in their sheet's script, never in this repo):
--   insert into vendor_sync values ('j3', encode(extensions.gen_random_bytes(24), 'hex')) on conflict (vendor_id) do update set token = excluded.token returning token;

-- Closing a request: what the player actually paid, and whether unfilled cards count as missed revenue.
alter table orders add column if not exists paid numeric(10,2) check (paid >= 0);
alter table orders add column if not exists track_missed boolean not null default true;
grant update (paid, track_missed) on orders to authenticated;

-- One key per vendor for their sheet. RLS on and no policies: only the function below reads it.
create table if not exists vendor_sync (vendor_id text primary key references vendors on delete cascade, token text not null unique check (length(token) >= 32));
alter table vendor_sync enable row level security;
revoke all on vendor_sync from anon, authenticated;

-- Closed requests (Completed → Sold, No-show → Cancelled) since a time, as rows in the vendor's History format:
-- Quote # · Status · Customer · Quoted · Closed · Cards · Total · Currency · Short cards · Lost sales · Cards in quote.
-- Times are Calgary time. Never returns player emails. Sell offers are left out (the sheet tracks sales only).
create or replace function vendor_history(p_token text, p_since timestamptz default '-infinity') returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row_data order by closed_at), '[]'::jsonb) from (
    select o.closed_at, jsonb_build_object(
      'code', o.code,
      'status', case o.status when 'done' then 'Sold' else 'Cancelled' end,
      'customer', o.nickname,
      'quoted', to_char(o.created_at at time zone 'America/Edmonton', 'YYYY-MM-DD"T"HH24:MI:SS'),
      'closed', to_char(o.closed_at at time zone 'America/Edmonton', 'YYYY-MM-DD"T"HH24:MI:SS'),
      'closedAt', o.closed_at,
      'cards', case when o.status = 'done' then (select coalesce(sum(qty), 0) from order_lines l where l.code = o.code and l.bring) else 0 end,
      'total', case when o.status = 'done' then coalesce(o.paid, (select coalesce(sum(est * qty), 0) from order_lines l where l.code = o.code and l.bring)) else 0 end,
      'short', case when t.track then (select coalesce(sum(qty), 0) from order_lines l where l.code = o.code and not l.bring) else 0 end,
      'lost', case when t.track then (select coalesce(sum(est * qty), 0) from order_lines l where l.code = o.code and not l.bring) else 0 end,
      'list', (select string_agg(case when l.bring then l.qty else 0 end || 'x ' || coalesce(nullif(l.name, ''), 'Card #' || l.card_id)
                 || case when l.ver = 'F' then ' (Foil)' else '' end || case when not l.bring then ' (' || l.qty || ' short)' else '' end, '; ' order by l.n)
               from order_lines l where l.code = o.code and (l.bring or t.track))
    ) row_data
    from orders o join vendor_sync s on s.vendor_id = o.vendor_id and s.token = p_token
    cross join lateral (select o.status = 'done' and o.track_missed as track) t
    where o.kind = 'request' and o.status in ('done', 'noshow') and o.closed_at > p_since
    order by o.closed_at limit 500
  ) x $$;
revoke all on function vendor_history(text, timestamptz) from public;
grant execute on function vendor_history(text, timestamptz) to anon;

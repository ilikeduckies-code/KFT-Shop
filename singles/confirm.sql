-- KFT Singles: partial amounts and the player's pickup confirmation. Run after history.sql (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/confirm.sql --yes
-- Vendor sets "have" per line (1 of 3). If short, they ask the player; the player confirms, removes cards or cancels
-- on their request page, and the vendor's Discord hears about it. No reply by pickup counts as yes.

alter table order_lines add column if not exists have int;            -- null = not set yet (all of qty unless bring is off)
alter table order_lines add column if not exists dropped boolean not null default false; -- the player removed this card
alter table order_lines drop constraint if exists order_lines_have_check;
alter table order_lines add constraint order_lines_have_check check (have between 0 and qty);
grant update (have) on order_lines to authenticated;                 -- vendor RLS policy "vendor marks lines" already limits rows

alter table orders add column if not exists confirm text check (confirm in ('asked', 'yes'));
alter table orders add column if not exists asked_at timestamptz;
alter table orders add column if not exists replied_at timestamptz;

-- How many the vendor will bring for a line.
create or replace function line_have(l order_lines) returns int language sql immutable as
  $$ select case when l.dropped then 0 else coalesce(l.have, case when l.bring then l.qty else 0 end) end $$;

-- Vendor: ask the player to confirm (after setting what they have).
create or replace function ask_player(p_code text) returns void language plpgsql security definer set search_path = public as $$
begin
  update orders set confirm = 'asked', asked_at = now(), replied_at = null
    where code = upper(trim(p_code)) and status = 'open' and kind = 'request' and my_vendor(vendor_id);
  if not found then raise exception 'not your open request'; end if;
end $$;
revoke all on function ask_player(text) from public, anon; grant execute on function ask_player(text) to authenticated;

-- Player (by code): confirm pickup, or remove one card.
create or replace function confirm_pickup(p_code text) returns void language sql security definer set search_path = public as
  $$ update orders set confirm = 'yes', replied_at = now() where code = upper(trim(p_code)) and status = 'open' and kind = 'request' $$;
create or replace function drop_line(p_code text, p_n int) returns void language sql security definer set search_path = public as
  $$ update order_lines l set dropped = true from orders o
     where l.code = o.code and o.code = upper(trim(p_code)) and l.n = p_n and o.status = 'open' $$;
grant execute on function confirm_pickup(text), drop_line(text, int) to anon, authenticated;

-- The player's request page.
create or replace function get_order(p_code text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', o.code, 'kind', o.kind, 'vendorId', o.vendor_id, 'vendor', v.name, 'nickname', o.nickname, 'event', o.event_date,
    'otherDay', o.other_day, 'status', o.status, 'confirm', o.confirm, 'askedAt', o.asked_at, 'repliedAt', o.replied_at,
    'hasEmail', exists (select 1 from order_contacts k where k.code = o.code),
    'lines', (select jsonb_agg(jsonb_build_object('n', l.n, 'id', l.card_id, 'ver', l.ver, 'qty', l.qty, 'est', l.est, 'why', l.why, 'bring', l.bring,
                'have', line_have(l), 'set', l.have is not null or not l.bring, 'dropped', l.dropped, 'name', l.name) order by l.n) from order_lines l where l.code = o.code))
  from orders o join vendors v on v.id = o.vendor_id where o.code = upper(trim(p_code)) $$;

-- Tell the vendor's Discord about the player's reply. Never the code: whoever has it can open, change or cancel the request.
create or replace function ping_vendor(p_vendor text, p_text text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare v vendors;
begin
  select * into v from vendors where id = p_vendor;
  if 'discord' = any(v.notify) and v.notify_discord like 'https://discord.com/api/webhooks/%' then
    perform net.http_post(v.notify_discord, jsonb_build_object('username', 'KFT Singles', 'content', left(p_text, 1990), 'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)),
      headers := '{"Content-Type":"application/json"}'::jsonb);
  end if;
end $$;
revoke all on function ping_vendor(text, text) from public, anon, authenticated;

create or replace function notify_reply() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; tot numeric; who text := regexp_replace(new.nickname, '[`*_~|<>@#]', '', 'g');
begin
  select coalesce(sum(line_have(l)), 0), coalesce(sum(l.est * line_have(l)), 0) into n, tot from order_lines l where l.code = new.code;
  if new.confirm = 'yes' and old.confirm is distinct from 'yes' then
    perform ping_vendor(new.vendor_id, format(E'**%s confirmed pickup**\n%s card%s · estimate %s · Pickup %s\nhttps://shop.kungfuteacalgary.ca/singles/vendor.html',
      who, n, case when n = 1 then '' else 's' end, to_char(tot, 'FM$999,990.00'), to_char(new.event_date, 'Dy Mon FMDD')));
  elsif new.status = 'cancelled' and old.status = 'open' then
    perform ping_vendor(new.vendor_id, format(E'**%s cancelled a %s**\n%s card%s · estimate %s · Pickup %s\nNo need to bring those cards.\nhttps://shop.kungfuteacalgary.ca/singles/vendor.html',
      who, case new.kind when 'sell' then 'sell offer' else 'request' end, n, case when n = 1 then '' else 's' end, to_char(tot, 'FM$999,990.00'), to_char(new.event_date, 'Dy Mon FMDD')));
  end if;
  return null;
exception when others then raise warning 'notify_reply %: %', new.code, sqlerrm; return null;
end $$;
revoke all on function notify_reply() from public, anon, authenticated;
drop trigger if exists orders_reply on orders;
create trigger orders_reply after update of confirm, status on orders for each row execute function notify_reply();

-- The vendor's History feed, now counting partial amounts ("2x Undertitan (1 short)") and leaving out cards the player removed.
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
      'cards', case when o.status = 'done' then (select coalesce(sum(line_have(l)), 0) from order_lines l where l.code = o.code) else 0 end,
      'total', case when o.status = 'done' then coalesce(o.paid, (select coalesce(sum(l.est * line_have(l)), 0) from order_lines l where l.code = o.code)) else 0 end,
      'short', case when t.track then (select coalesce(sum(l.qty - line_have(l)), 0) from order_lines l where l.code = o.code and not l.dropped) else 0 end,
      'lost', case when t.track then (select coalesce(sum(l.est * (l.qty - line_have(l))), 0) from order_lines l where l.code = o.code and not l.dropped) else 0 end,
      'list', (select string_agg(line_have(l) || 'x ' || coalesce(nullif(l.name, ''), 'Card #' || l.card_id)
                 || case when l.ver = 'F' then ' (Foil)' else '' end
                 || case when t.track and line_have(l) < l.qty then ' (' || (l.qty - line_have(l)) || ' short)' else '' end, '; ' order by l.n)
               from order_lines l where l.code = o.code and not l.dropped and (line_have(l) > 0 or t.track))
    ) row_data
    from orders o join vendor_sync s on s.vendor_id = o.vendor_id and s.token = p_token
    cross join lateral (select o.status = 'done' and o.track_missed as track) t
    where o.kind = 'request' and o.status in ('done', 'noshow') and o.closed_at > p_since
    order by o.closed_at limit 500
  ) x $$;

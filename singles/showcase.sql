-- KFT Singles: vendor showcases (Collectr link, single cards, firm prices) and "none in stock". Run after confirm.sql (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/showcase.sql --yes

-- 1. A request the vendor can't fill at all closes as 'unfilled': the player sees "can't be filled", not a pickup.
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('open', 'done', 'noshow', 'cancelled', 'unfilled'));

create or replace function ask_player(p_code text) returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select coalesce(sum(line_have(l)), 0) into n from order_lines l where l.code = upper(trim(p_code));
  update orders set confirm = 'asked', asked_at = now(), replied_at = null,
      status = case when n = 0 then 'unfilled' else status end, closed_at = case when n = 0 then now() else closed_at end
    where code = upper(trim(p_code)) and status = 'open' and kind = 'request' and my_vendor(vendor_id);
  if not found then raise exception 'not your open request'; end if;
end $$;

-- 2. The vendor's Collectr showcase handle (the build job reads it every 3 hours).
alter table vendors add column if not exists collectr text check (collectr ~ '^[A-Za-z0-9_.-]{1,40}$');
grant select (collectr) on vendors to authenticated; grant update (collectr) on vendors to authenticated; -- vendors read only listed columns (schema.sql)
create or replace view vendors_public as
  select id, name, blurb, buying, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value, collectr from vendors where active;
grant select on vendors_public to anon, authenticated;
-- The view runs as its owner, so writes through it would skip row-level security: read-only for everyone.
revoke insert, update, delete, truncate on vendors_public from anon, authenticated;
revoke truncate on all tables in schema public from anon, authenticated; -- the API never needs it
update vendors set collectr = 'j3origins' where id = 'j3' and collectr is null;

-- 3. Cards a vendor adds by hand, and firm prices (also on Collectr cards: added = false means "price only").
create table if not exists vendor_stock (
  vendor_id text not null references vendors on delete cascade,
  card_id int not null,
  ver text not null check (ver in ('N', 'F')),
  added boolean not null default true,
  price numeric(10,2) check (price > 0 and price < 100000),
  primary key (vendor_id, card_id, ver));
alter table vendor_stock enable row level security;
drop policy if exists "public reads stock" on vendor_stock;
create policy "public reads stock" on vendor_stock for select using (exists (select 1 from vendors v where v.id = vendor_id and v.active) or my_vendor(vendor_id));
drop policy if exists "vendor edits stock" on vendor_stock;
create policy "vendor edits stock" on vendor_stock for all using (my_vendor(vendor_id)) with check (my_vendor(vendor_id));
grant select on vendor_stock to anon, authenticated; grant insert, update, delete on vendor_stock to authenticated;

-- 4. A firm price is set by the server when the request is placed, so it can't be faked, and it doesn't follow the market.
alter table order_lines add column if not exists firm boolean not null default false;

create or replace function place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare c text; i int := 0; l jsonb; fp numeric;
begin
  if p_kind not in ('request','sell') then raise exception 'kind'; end if;
  if p_event < current_date or p_event > current_date + 60 then raise exception 'bad date'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 300 then raise exception 'bad lines'; end if;
  if not exists (select 1 from vendors where id = p_vendor and active and (p_kind = 'request' or buying)) then raise exception 'vendor'; end if;
  if nullif(trim(p_email), '') is not null and trim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'email'; end if;
  loop -- 4 characters, no look-alikes (0/O, 1/I/L)
    c := (case p_kind when 'request' then 'RB-' else 'SL-' end) ||
      (select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(b, k) % 31), 1), '') from (select extensions.gen_random_bytes(4) b) x, generate_series(0, 3) k);
    exit when not exists (select 1 from orders where code = c);
  end loop;
  insert into orders (code, kind, vendor_id, nickname, event_date, other_day) values (c, p_kind, p_vendor, left(trim(p_nick), 30), p_event, coalesce(p_other_day, false));
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    fp := null;
    if p_kind = 'request' then select s.price into fp from vendor_stock s where s.vendor_id = p_vendor and s.card_id = (l->>'id')::int and s.ver = coalesce(l->>'ver', 'N'); end if;
    insert into order_lines (code, n, card_id, ver, qty, est, why, name, firm) values (c, i, (l->>'id')::int, coalesce(l->>'ver', 'N'), (l->>'qty')::int,
      coalesce(fp, (l->>'est')::numeric), left(l->>'why', 200),
      left(regexp_replace(l->>'name', '[\r\n`*_~|<>@#]', '', 'g'), 80), fp is not null); -- plain text only: no Discord formatting or pings
  end loop;
  if nullif(trim(p_email), '') is not null then insert into order_contacts values (c, lower(trim(p_email))); end if;
  return c;
end $$;

create or replace function get_order(p_code text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', o.code, 'kind', o.kind, 'vendorId', o.vendor_id, 'vendor', v.name, 'nickname', o.nickname, 'event', o.event_date,
    'otherDay', o.other_day, 'status', o.status, 'confirm', o.confirm, 'askedAt', o.asked_at, 'repliedAt', o.replied_at,
    'hasEmail', exists (select 1 from order_contacts k where k.code = o.code),
    'lines', (select jsonb_agg(jsonb_build_object('n', l.n, 'id', l.card_id, 'ver', l.ver, 'qty', l.qty, 'est', l.est, 'why', l.why, 'bring', l.bring,
                'have', line_have(l), 'set', l.have is not null or not l.bring, 'dropped', l.dropped, 'name', l.name, 'firm', l.firm) order by l.n) from order_lines l where l.code = o.code))
  from orders o join vendors v on v.id = o.vendor_id where o.code = upper(trim(p_code)) $$;

-- 5. History feed: "Unfilled" rows count every card as short (lost sales) when tracking is on.
create or replace function vendor_history(p_token text, p_since timestamptz default '-infinity') returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row_data order by closed_at), '[]'::jsonb) from (
    select o.closed_at, jsonb_build_object(
      'code', o.code,
      'status', case o.status when 'done' then 'Sold' when 'unfilled' then 'Unfilled' else 'Cancelled' end,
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
    cross join lateral (select o.status in ('done', 'unfilled') and o.track_missed as track) t
    where o.kind = 'request' and o.status in ('done', 'noshow', 'unfilled') and o.closed_at > p_since
    order by o.closed_at limit 500
  ) x $$;

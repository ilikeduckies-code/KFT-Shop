-- KFT Singles: Supabase schema. Run once in the Supabase SQL editor.
-- Rules it enforces: players have no accounts; vendors never see player emails; Kung Fu Tea adds vendors by hand.

create extension if not exists pg_cron;

-- Vendors. Kung Fu Tea inserts rows here (no public sign-up).
create table vendors (
  id text primary key,                         -- short slug, e.g. 'j3'
  name text not null,
  blurb text not null default '',
  notify text not null default 'discord' check (notify in ('discord','email')),
  notify_to text,                              -- Discord webhook URL or email, set by Kung Fu Tea only
  buying boolean not null default true,
  terms_text text not null default '', terms_pays text not null default '', terms_condition text not null default '',
  default_pay_type text not null default 'pct' check (default_pay_type in ('pct','flat')),
  default_pay_value numeric(8,2) not null default 50 check (default_pay_value >= 0),
  active boolean not null default true,        -- Kung Fu Tea can pause a vendor
  created_at timestamptz not null default now()
);
-- Which signed-in users act for which vendor (magic-link email accounts).
create table vendor_members (user_id uuid references auth.users on delete cascade, vendor_id text references vendors on delete cascade, primary key (user_id, vendor_id));
create function my_vendor(v text) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from vendor_members where user_id = auth.uid() and vendor_id = v) $$;

create table buy_list_items (
  vendor_id text references vendors on delete cascade,
  card_id int not null,                        -- TCGplayer product id, same as riftbound.json "id"
  ver text not null check (ver in ('N','F','*')),
  pay_type text check (pay_type in ('pct','flat')), -- null = vendor default
  pay_value numeric(8,2) check (pay_value >= 0),
  position int not null default 0,
  primary key (vendor_id, card_id, ver)
);
create table buy_rules (
  id text not null,
  vendor_id text references vendors on delete cascade,
  position int not null,                       -- first matching rule wins
  name text not null, enabled boolean not null default true,
  min_price numeric(8,2), max_price numeric(8,2),
  sets text[] not null default '{}', rarities text[] not null default '{}', versions text[] not null default '{}',
  min_qty int not null default 1 check (min_qty >= 1),
  pay_type text not null check (pay_type in ('pct','flat')), pay_value numeric(8,2) not null check (pay_value >= 0),
  primary key (vendor_id, id)
);

-- Requests (player buys) and sells (player sells) share one table.
create table orders (
  code text primary key,                       -- 'RB-XXXX' or 'SL-XXXX', the player's only key
  kind text not null check (kind in ('request','sell')),
  vendor_id text not null references vendors,
  nickname text not null check (length(nickname) between 1 and 30),
  event_date date not null,
  other_day boolean not null default false,
  status text not null default 'open' check (status in ('open','done','noshow','cancelled')),
  created_at timestamptz not null default now(), closed_at timestamptz
);
create table order_lines (
  code text references orders on delete cascade,
  n int, card_id int,                          -- null card_id = bulk pile
  ver text not null, qty int not null check (qty between 1 and 5000),
  est numeric(10,2),                           -- estimate (request) or offer (sell) when sent
  why text, bring boolean not null default true,
  primary key (code, n)
);
-- Emails live apart, with no policies, so no vendor can ever read them.
create table order_contacts (code text primary key references orders on delete cascade, email text not null);

alter table vendors enable row level security; alter table vendor_members enable row level security;
alter table buy_list_items enable row level security; alter table buy_rules enable row level security;
alter table orders enable row level security; alter table order_lines enable row level security; alter table order_contacts enable row level security;

-- Public: active vendors' public fields, buy lists and rules (the sell page needs them).
create view vendors_public as
  select id, name, blurb, buying, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value from vendors where active;
grant select on vendors_public to anon, authenticated;
create policy "vendor reads self" on vendors for select using (my_vendor(id));
create policy "vendor edits self" on vendors for update using (my_vendor(id)) with check (my_vendor(id));
revoke insert, update, delete on vendors from anon, authenticated;
grant update (blurb, notify, buying, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value) on vendors to authenticated; -- not name, notify_to or active
create policy "public reads buy lists" on buy_list_items for select using (exists (select 1 from vendors v where v.id = vendor_id and v.active) or my_vendor(vendor_id));
create policy "vendor edits buy list" on buy_list_items for all using (my_vendor(vendor_id)) with check (my_vendor(vendor_id));
create policy "public reads rules" on buy_rules for select using (exists (select 1 from vendors v where v.id = vendor_id and v.active) or my_vendor(vendor_id));
create policy "vendor edits rules" on buy_rules for all using (my_vendor(vendor_id)) with check (my_vendor(vendor_id));
create policy "member reads self" on vendor_members for select using (user_id = auth.uid());
-- The two policies above read vendors as the caller; let them see the active flag.
create policy "public sees active vendors exist" on vendors for select using (active);
revoke select on vendors from anon; grant select (id, active) on vendors to anon;
revoke select on vendors from authenticated;
grant select (id, name, blurb, notify, buying, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value, active) on vendors to authenticated; -- never notify_to

-- Vendors see and close their own orders.
create policy "vendor reads orders" on orders for select using (my_vendor(vendor_id));
create policy "vendor closes orders" on orders for update using (my_vendor(vendor_id)) with check (my_vendor(vendor_id));
revoke insert, update, delete on orders from anon, authenticated; grant update (status, closed_at) on orders to authenticated;
create policy "vendor reads lines" on order_lines for select using (exists (select 1 from orders o where o.code = order_lines.code and my_vendor(o.vendor_id)));
create policy "vendor marks lines" on order_lines for update using (exists (select 1 from orders o where o.code = order_lines.code and my_vendor(o.vendor_id)));
revoke insert, update, delete on order_lines from anon, authenticated; grant update (bring) on order_lines to authenticated;
revoke all on order_contacts from anon, authenticated;

-- Players: create, read and cancel by code only, through these functions.
create function place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare c text; i int := 0; l jsonb;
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
    insert into order_lines (code, n, card_id, ver, qty, est, why) values (c, i, (l->>'id')::int, coalesce(l->>'ver', 'N'), (l->>'qty')::int, (l->>'est')::numeric, left(l->>'why', 200));
  end loop;
  if nullif(trim(p_email), '') is not null then insert into order_contacts values (c, lower(trim(p_email))); end if;
  return c;
end $$;
create function get_order(p_code text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', o.code, 'kind', o.kind, 'vendorId', o.vendor_id, 'vendor', v.name, 'nickname', o.nickname, 'event', o.event_date,
    'otherDay', o.other_day, 'status', o.status, 'hasEmail', exists (select 1 from order_contacts k where k.code = o.code),
    'lines', (select jsonb_agg(jsonb_build_object('id', l.card_id, 'ver', l.ver, 'qty', l.qty, 'est', l.est, 'why', l.why, 'bring', l.bring) order by l.n) from order_lines l where l.code = o.code))
  from orders o join vendors v on v.id = o.vendor_id where o.code = upper(trim(p_code)) $$;
create function cancel_order(p_code text) returns void language sql security definer set search_path = public as
  $$ update orders set status = 'cancelled', closed_at = now() where code = upper(trim(p_code)) and status = 'open' $$;
create function forget_email(p_code text) returns void language sql security definer set search_path = public as
  $$ delete from order_contacts where code = upper(trim(p_code)) $$;
-- Vendors: replace their whole buy list / rule set in one call (the vendor page saves this way).
create function save_buy_list(p_vendor text, p_items jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not my_vendor(p_vendor) then raise exception 'not your vendor'; end if;
  if jsonb_array_length(p_items) > 5000 then raise exception 'too many'; end if;
  delete from buy_list_items where vendor_id = p_vendor;
  insert into buy_list_items (vendor_id, card_id, ver, pay_type, pay_value, position)
    select p_vendor, (i->>'card_id')::int, i->>'ver', i->>'pay_type', (i->>'pay_value')::numeric, (i->>'position')::int from jsonb_array_elements(p_items) i
    on conflict (vendor_id, card_id, ver) do nothing;
end $$;
create function save_rules(p_vendor text, p_rules jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not my_vendor(p_vendor) then raise exception 'not your vendor'; end if;
  if jsonb_array_length(p_rules) > 50 then raise exception 'too many'; end if;
  delete from buy_rules where vendor_id = p_vendor;
  insert into buy_rules (id, vendor_id, position, name, enabled, min_price, max_price, sets, rarities, versions, min_qty, pay_type, pay_value)
    select r->>'id', p_vendor, (r->>'position')::int, left(r->>'name', 60), (r->>'enabled')::boolean, (r->>'min_price')::numeric, (r->>'max_price')::numeric,
      array(select jsonb_array_elements_text(r->'sets')), array(select jsonb_array_elements_text(r->'rarities')), array(select jsonb_array_elements_text(r->'versions')),
      greatest(1, (r->>'min_qty')::int), r->>'pay_type', (r->>'pay_value')::numeric
    from jsonb_array_elements(p_rules) r;
end $$;
revoke execute on function save_buy_list, save_rules from public, anon; grant execute on function save_buy_list, save_rules to authenticated;

revoke execute on function place_order, get_order, cancel_order, forget_email, my_vendor from public;
grant execute on function place_order, get_order, cancel_order, forget_email to anon, authenticated;
grant execute on function my_vendor to anon, authenticated;

-- Privacy policy: emails deleted 30 days after the pickup date. Runs nightly at 3:15 UTC.
select cron.schedule('forget-emails', '15 3 * * *',
  $$ delete from order_contacts k using orders o where o.code = k.code and o.event_date < current_date - 30 $$);

-- First vendor, with the sample buy rules from the preview (J3 changes them from the vendor page).
insert into vendors (id, name, blurb, notify, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value) values
  ('j3', 'J3Origins', 'Riftbound singles every week. High-end binders (cards over about $5) at every game night.', 'discord',
   'I check every card at the table. Near mint and lightly played only. Paid on the spot.', 'Cash or e-transfer', 'Near mint or lightly played', 'pct', 55);
insert into buy_rules (id, vendor_id, position, name, max_price, min_price, min_qty, pay_type, pay_value) values
  ('r1', 'j3', 1, 'Bulk', 1, null, 500, 'flat', 0.01),
  ('r2', 'j3', 2, 'Cards $10 and up', null, 10, 1, 'pct', 65),
  ('r3', 'j3', 3, 'Cards $2 to $10', 10, 2, 1, 'pct', 50);

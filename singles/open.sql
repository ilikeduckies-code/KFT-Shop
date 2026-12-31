-- KFTCG Singles: open cards. What the first vendor doesn't have goes to the other vendors as offers. Run last (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/open.sql --yes
-- This is the newest place_order, get_order, alert_text, move_order, cancel_order, confirm_pickup, drop_line and ask_player: don't re-run the older files after it.
-- An offer for all of the open cards wins at once. Otherwise offers wait 12 hours (never past noon on pickup day), then the most cards wins, earlier offer on a tie.
-- A won offer is the vendor's own order with its own code. `parent` points at open_ref, never at the player's code: that code can change or cancel the first vendor's part.

alter table orders add column if not exists share boolean not null default false;             -- the player's OK to ask other vendors
alter table orders add column if not exists open_ref uuid not null default gen_random_uuid(); -- what other vendors see instead of the code
alter table orders add column if not exists offers_end timestamptz;
create unique index if not exists orders_open_ref on orders (open_ref);
alter table orders add column if not exists parent uuid references orders (open_ref) on delete cascade;
create index if not exists orders_parent on orders (parent) where parent is not null;
alter table order_lines add column if not exists of_n int;                                    -- the line of the parent this fills
alter table order_lines add column if not exists released boolean not null default false;     -- the vendor put it back
alter table order_lines add column if not exists listed boolean not null default false;       -- a short count already put this card on the vendor's Out of stock list
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('open', 'done', 'noshow', 'cancelled', 'unfilled', 'rejected', 'released'));

-- lines: { line number: how many }, ests: { line number: that vendor's price each }
create table if not exists open_offers (code text not null references orders (code) on delete cascade, vendor_id text not null references vendors (id) on delete cascade,
  at timestamptz not null default clock_timestamp(), lines jsonb not null, ests jsonb not null default '{}', primary key (code, vendor_id));
create table if not exists lost_offers (id bigint generated always as identity primary key, vendor_id text not null references vendors (id) on delete cascade,
  at timestamptz not null default now(), event_date date not null, why text not null, of_n int, lines jsonb not null);
alter table open_offers enable row level security; alter table lost_offers enable row level security; -- no policies: only the functions below touch them
revoke all on open_offers, lost_offers from anon, authenticated;

create or replace function new_code(p_kind text) returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  loop -- 6 characters, no look-alikes (0/O, 1/I/L)
    c := (case p_kind when 'request' then 'RB-' else 'SL-' end) ||
      (select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(b, k) % 31), 1), '') from (select extensions.gen_random_bytes(6) b) x, generate_series(0, 5) k);
    exit when not exists (select 1 from orders where code = c);
  end loop;
  return c;
end $$;

-- How many of a line other vendors already have. A card the player turned down counts too, so it isn't offered again.
create or replace function claimed_of(p_ref uuid, p_n int) returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when x.dropped then x.qty else line_have(x) end), 0)::int from order_lines x join orders k on k.code = x.code where k.parent = p_ref and x.of_n = p_n $$;
create or replace function open_lines(p_code text) returns table (n int, card_id int, ver text, name text, want int) language sql stable security definer set search_path = public as $$
  select * from (select l.n, l.card_id, l.ver, l.name, l.qty - line_have(l) - claimed_of(o.open_ref, l.n) want from order_lines l join orders o on o.code = l.code where l.code = p_code and not l.dropped) x where want > 0 $$;
-- Noon in Calgary is 18:00 UTC all year.
create or replace function offers_open(o orders) returns boolean language sql stable set search_path = public as $$
  select o.kind = 'request' and o.share and o.parent is null and o.confirm is not null and not o.other_day and o.status in ('open', 'unfilled') and now() < (o.event_date + time '18:00') at time zone 'UTC' $$;
create or replace function card_list(p jsonb) returns text language sql immutable as $$
  select string_agg(E'\n• ' || (x->>'qty') || 'x ' || coalesce(nullif(x->>'name', ''), 'Card #' || (x->>'id')) || case x->>'ver' when 'F' then ' (Foil)' else '' end, '') from (select x from jsonb_array_elements(p) x limit 20) y $$;

-- Discord message to every other vendor who's coming that night. Only cards and the night: no nickname, code or note.
create or replace function ping_open(p_code text, p_skip text default null) returns void language plpgsql security definer set search_path = public as $$
declare o orders; n int; cards jsonb; v record;
begin
  select * into o from orders where code = p_code;
  if not offers_open(o) then return; end if;
  select sum(want), jsonb_agg(jsonb_build_object('qty', want, 'name', name, 'id', card_id, 'ver', ver)) into n, cards from open_lines(p_code);
  if n is null then return; end if;
  for v in select id from vendors where active and id <> o.vendor_id and id is distinct from p_skip and not o.event_date = any(away) loop
    perform ping_vendor(v.id, format(E'**%s open card%s for %s**\nAnother vendor doesn''t have %s. If you have %s, the sale is yours right away.%s\n\nhttps://shop.kungfuteacalgary.ca/singles/vendor.html',
      n, case when n = 1 then '' else 's' end, to_char(o.event_date, 'Dy Mon FMDD'), case when n = 1 then 'it' else 'them' end, case when n = 1 then 'it' else 'all of them' end, card_list(cards)));
  end loop;
exception when others then raise warning 'ping_open %: %', p_code, sqlerrm; -- an alert must never block an order
end $$;

-- Moves offers to the vendors' Outbid list. why: 'all' or 'more' (another vendor had all of the cards, or more of them), 'gone' (the request changed).
create or replace function lose_offers(p_code text, p_vendors text[], p_why text, p_of int) returns void language plpgsql security definer set search_path = public as $$
declare o orders; f record; cards jsonb;
begin
  select * into o from orders where code = p_code;
  for f in delete from open_offers where code = p_code and vendor_id = any(p_vendors) returning * loop
    select jsonb_agg(jsonb_build_object('id', l.card_id, 'ver', l.ver, 'qty', (f.lines->>l.n::text)::int, 'name', l.name) order by l.n) into cards from order_lines l where l.code = p_code and f.lines ? l.n::text;
    insert into lost_offers (vendor_id, event_date, why, of_n, lines) values (f.vendor_id, o.event_date, p_why, p_of, cards);
    begin
      perform ping_vendor(f.vendor_id, format(E'**Your offer for %s is closed**\n%s No need to bring:%s\n\nhttps://shop.kungfuteacalgary.ca/singles/vendor.html', to_char(o.event_date, 'Dy Mon FMDD'),
        case p_why when 'all' then 'Another vendor had all of the cards.' when 'more' then 'Another vendor had more of the cards, or offered first.' else 'The request changed, so these cards aren''t open anymore.' end, card_list(cards)));
    exception when others then raise warning 'lose_offers: %', sqlerrm; end;
  end loop;
end $$;

-- Hands out whatever is decided for one request. The row lock makes offers on the same request take turns, so a card can't be sold twice.
create or replace function settle_offers(p_code text) returns void language plpgsql security definer set search_path = public as $$
declare o orders; f record; v vendors; tot int; why text := 'gone'; first_of int; c text;
begin
  select * into o from orders where code = p_code for update;
  if not exists (select 1 from open_offers where code = p_code) then return; end if;
  if not (o.share and o.confirm is not null and o.status in ('open', 'unfilled')) then
    perform lose_offers(p_code, array(select vendor_id from open_offers where code = p_code), 'gone', null); return; end if;
  delete from open_offers x using vendors w where x.code = p_code and w.id = x.vendor_id and (o.event_date = any(w.away) or not w.active);
  loop
    select sum(want) into tot from open_lines(p_code);
    select * into f from (select x.*, (select coalesce(sum(least(l.want, (x.lines->>l.n::text)::int)), 0) from open_lines(p_code) l where x.lines ? l.n::text) size from open_offers x where x.code = p_code) y
      where size > 0 order by size desc, at limit 1;
    exit when not found or (f.size < tot and now() < o.offers_end);
    if why = 'gone' then first_of := tot; why := case when f.size = tot then 'all' else 'more' end; end if; -- the first winner is the one who beat the rest
    select * into v from vendors where id = f.vendor_id;
    c := new_code('request');
    insert into orders (code, kind, parent, vendor_id, nickname, event_date, contact, min_price, confirm, asked_at, counted_at, track_missed)
      values (c, 'request', o.open_ref, v.id, o.nickname, o.event_date, case when o.contact in ('discord', 'none') or v.socials ? o.contact then o.contact when o.contact is not null then 'discord' end, v.min_price, 'asked', now(), now(), false);
    insert into order_lines (code, n, of_n, card_id, ver, name, qty, have, est, firm)
      select c, row_number() over (order by l.n), l.n, l.card_id, l.ver, l.name, least(l.want, (f.lines->>l.n::text)::int), least(l.want, (f.lines->>l.n::text)::int), coalesce(s.price, greatest((f.ests->>l.n::text)::numeric, v.min_price)), s.price is not null
      from open_lines(p_code) l left join vendor_stock s on s.vendor_id = v.id and s.card_id = l.card_id and s.ver = l.ver where (f.lines->>l.n::text)::int > 0;
    delete from open_offers where code = p_code and vendor_id = f.vendor_id;
  end loop;
  perform lose_offers(p_code, array(select x.vendor_id from open_offers x where x.code = p_code and not exists (select 1 from open_lines(p_code) l where (x.lines->>l.n::text)::int > 0)), why, first_of);
end $$;
create or replace function settle_all() returns void language plpgsql security definer set search_path = public as $$
declare c text;
begin
  for c in select distinct code from open_offers order by code loop
    begin perform settle_offers(c); exception when others then raise warning 'settle_offers %: %', c, sqlerrm; end; -- one bad request must not hold up the rest
  end loop;
  delete from lost_offers where at < now() - interval '3 days' or event_date < (now() at time zone 'America/Edmonton')::date;
end $$;

/* ---- Vendors ---- */
create or replace function open_cards(p_vendor text) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('ref', o.open_ref, 'event', o.event_date, 'held', case when f.code is not null then o.offers_end end,
      'lines', (select jsonb_agg(jsonb_build_object('n', l.n, 'id', l.card_id, 'ver', l.ver, 'want', l.want, 'mine', coalesce((f.lines->>l.n::text)::int, 0)) order by l.n) from open_lines(o.code) l)) order by o.event_date, o.created_at), '[]')
  from orders o join vendors v on v.id = p_vendor left join open_offers f on f.code = o.code and f.vendor_id = p_vendor
  where my_vendor(p_vendor) and v.active and o.vendor_id <> p_vendor and offers_open(o) and not o.event_date = any(v.away) and exists (select 1 from open_lines(o.code)) $$;
create or replace function lost_cards(p_vendor text) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'event', event_date, 'why', why, 'of', of_n, 'lines', lines) order by at desc), '[]') from lost_offers
  where my_vendor(p_vendor) and vendor_id = p_vendor and at > now() - interval '3 days' and event_date >= (now() at time zone 'America/Edmonton')::date $$;
-- How much of this vendor's own requests other vendors are bringing.
create or replace function claimed_lines(p_vendor text) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'n', l.n, 'claimed', claimed_of(o.open_ref, l.n))), '[]') from orders o join order_lines l on l.code = o.code
  where my_vendor(p_vendor) and o.vendor_id = p_vendor and exists (select 1 from orders k where k.parent = o.open_ref) $$;

-- p_lines: { line number: how many }. All zeros takes the offer back. Answers 'won', 'held' or 'back'.
create or replace function offer_cards(p_vendor text, p_ref uuid, p_lines jsonb, p_ests jsonb default '{}') returns text language plpgsql security definer set search_path = public as $$
declare o orders; mine jsonb; prices jsonb;
begin
  if not my_vendor(p_vendor) then raise exception 'not your vendor'; end if;
  if jsonb_typeof(p_lines) is distinct from 'object' or exists (select 1 from jsonb_each(p_lines) where jsonb_typeof(value) <> 'number')
     or jsonb_typeof(p_ests) is distinct from 'object' or exists (select 1 from jsonb_each(p_ests) where jsonb_typeof(value) not in ('number', 'null') or (value #>> '{}')::numeric not between 0 and 99999999) then raise exception 'bad offer'; end if;
  select * into o from orders where open_ref = p_ref for update;
  if found then perform settle_offers(o.code); select * into o from orders where open_ref = p_ref; end if; -- a finished wait is decided before a new offer counts
  if o.code is null or not offers_open(o) or o.vendor_id = p_vendor or not exists (select 1 from vendors where id = p_vendor and active and not o.event_date = any(away))
     or exists (select 1 from jsonb_object_keys(p_lines) k where k not in (select n::text from open_lines(o.code))) then
    raise exception 'This card isn''t open anymore. Another vendor may have it' using errcode = 'P0422'; end if;
  select jsonb_object_agg(l.n, q), jsonb_object_agg(l.n, p_ests->l.n::text) into mine, prices
    from open_lines(o.code) l, lateral (select least(l.want, greatest(0, round((p_lines->>l.n::text)::numeric)))::int q) x where q > 0;
  if mine is null then delete from open_offers where code = o.code and vendor_id = p_vendor; return 'back'; end if;
  if not exists (select 1 from open_offers where code = o.code) then
    update orders set offers_end = least(now() + interval '12 hours', (event_date + time '18:00') at time zone 'UTC') where code = o.code; end if;
  insert into open_offers (code, vendor_id, lines, ests) values (o.code, p_vendor, mine, prices)
    on conflict (code, vendor_id) do update set lines = excluded.lines, ests = excluded.ests, at = clock_timestamp();
  perform settle_offers(o.code);
  return case when exists (select 1 from open_offers where code = o.code and vendor_id = p_vendor) then 'held' else 'won' end;
end $$;

-- "Can't bring": the card opens up again for the others.
create or replace function release_card(p_code text, p_n int) returns void language plpgsql security definer set search_path = public as $$
declare k orders; p text;
begin
  select code into p from orders where open_ref = (select parent from orders where code = p_code and my_vendor(vendor_id)) for update;
  select * into k from orders where code = p_code and status = 'open' and my_vendor(vendor_id) for update;
  if p is null or k.code is null then raise exception 'This request is closed' using errcode = 'P0422'; end if;
  update order_lines set have = 0, bring = false, released = true where code = p_code and n = p_n and not dropped and not released;
  if not found then return; end if;
  if not exists (select 1 from order_lines where code = p_code and not dropped and not released) then update orders set status = 'released', closed_at = now() where code = p_code; end if;
  perform settle_offers(p);
  perform ping_open(p, k.vendor_id);
end $$;

-- The first vendor finding more copies later can't take back cards another vendor already has.
create or replace function cap_have() returns trigger language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  if line_have(new) <= line_have(old) then return new; end if;
  select * into o from orders where code = new.code for update;
  if o.parent is not null and old.released then raise exception 'This card was put back' using errcode = 'P0422'; end if;
  if o.parent is null and line_have(new) + claimed_of(o.open_ref, new.n) > new.qty then raise exception 'This card is already coming from another vendor' using errcode = 'P0422'; end if;
  return new;
end $$;
drop trigger if exists lines_cap on order_lines;
create trigger lines_cap before update of have, bring on order_lines for each row execute function cap_have();

create or replace function ask_player(p_code text) returns void language plpgsql security definer set search_path = public as $$
declare n int; was text;
begin
  select coalesce(sum(line_have(l)), 0) into n from order_lines l where l.code = upper(trim(p_code));
  select confirm into was from orders where code = upper(trim(p_code)) for update;
  update orders set confirm = 'asked', asked_at = now(), counted_at = coalesce(counted_at, now()), replied_at = null,
      status = case when n = 0 then 'unfilled' else status end, closed_at = case when n = 0 then now() else closed_at end
    where code = upper(trim(p_code)) and status = 'open' and kind = 'request' and my_vendor(vendor_id);
  if not found then raise exception 'not your open request'; end if;
  -- Cards the vendor is short on go on their Out of stock list until they untick them. "Confirm again" adds only new shortages, so a card they unticked stays off.
  with short as (update order_lines l set listed = true from orders o where l.code = upper(trim(p_code)) and o.code = l.code and o.parent is null
      and l.card_id is not null and not l.dropped and line_have(l) < l.qty and (was is null or not l.listed) returning o.vendor_id, l.card_id, l.ver)
    insert into vendor_stock (vendor_id, card_id, ver, added, out) select distinct vendor_id, card_id, ver, false, true from short
    on conflict (vendor_id, card_id, ver) do update set out = true;
  if was is null then perform ping_open(upper(trim(p_code))); end if; -- once per count, not on every "Confirm again"
end $$;

/* ---- Players (by code). A vendor's own code for open cards can't move or cancel anything else ---- */
create or replace function confirm_pickup(p_code text) returns void language sql security definer set search_path = public as $$
  update orders o set confirm = 'yes', replied_at = now() from orders p where p.code = upper(trim(p_code)) and p.kind = 'request' and p.parent is null
    and (o.code = p.code or o.parent = p.open_ref and o.confirm is not null) and o.status = 'open' $$;
create or replace function cancel_order(p_code text) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where code = upper(trim(p_code)) and parent is null for update;
  if not found then return; end if;
  update orders set share = false where code = o.code and share;
  update orders set status = 'cancelled', closed_at = now() where (code = o.code or parent = o.open_ref) and status = 'open';
  perform settle_offers(o.code); -- ends the offers still waiting
end $$;
create or replace function drop_line(p_code text, p_n int) returns void language plpgsql security definer set search_path = public as $$
declare o orders; p text;
begin
  select * into o from orders where code = upper(trim(p_code));
  select code into p from orders where code = o.code and o.parent is null or open_ref = o.parent for update;
  if o.parent is not null and not exists (select 1 from order_lines where code = o.code and n <> p_n and not dropped and not released) then
    update orders set status = 'cancelled', closed_at = now() where code = o.code and status = 'open' and exists (select 1 from order_lines where code = o.code and n = p_n);
    if not found then return; end if;
    update order_lines set dropped = true where code = o.code and n = p_n;
  else
    update order_lines l set dropped = true from orders x where l.code = x.code and x.code = o.code and l.n = p_n and x.status = 'open';
  end if;
  perform settle_offers(p); -- fewer open cards can make a waiting offer complete
end $$;
create or replace function move_order(p_code text, p_event date) returns void language plpgsql security definer set search_path = public as $$
declare o orders; k text[]; today date := (now() at time zone 'America/Edmonton')::date;
begin
  select * into o from orders where code = upper(trim(p_code)) and status = 'open' and parent is null for update;
  if not found or o.event_date < today then raise exception 'This request is closed or its night has passed' using errcode = 'P0422'; end if;
  if o.moved >= 3 then raise exception 'This request has already moved 3 times' using errcode = 'P0422'; end if;
  if p_event is null or p_event <= today or p_event > today + 60 or p_event = o.event_date then raise exception 'bad date'; end if;
  if exists (select 1 from vendors where id = o.vendor_id and p_event = any(away)) then raise exception 'This vendor can''t make it that day' using errcode = 'P0422'; end if;
  -- Offers and other vendors' cards were for the old night. They open again once the first vendor recounts.
  perform lose_offers(o.code, array(select vendor_id from open_offers where code = o.code), 'gone', null);
  k := array(select code from orders where parent = o.open_ref and status = 'open');
  update orders set status = 'cancelled', closed_at = now() where code = any(k); -- before the lines, so the vendor's alert still counts the cards
  update order_lines set have = 0, bring = false, released = true where code = any(k) and not dropped;
  update orders set event_date = p_event, other_day = false, pickup_time = null, moved = moved + 1, confirm = null, asked_at = null, replied_at = null where code = o.code;
end $$;

/* ---- Patched from the live versions ---- */
CREATE OR REPLACE FUNCTION public.alert_text(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders; vname text; cards int; total numeric; head text; body text; line text; shown int := 0; lines int; r record;
  link text := 'https://shop.kungfuteacalgary.ca/singles/vendor.html';
  room int := 1900; -- leaves room for the "more" line, the link and the bold markers
begin
  select * into o from orders where code = p_code;
  select name into vname from vendors where id = o.vendor_id;
  select coalesce(sum(qty), 0), coalesce(sum(est * line_have(l)), 0), count(*) into cards, total, lines from order_lines l where code = p_code;
  head := case when o.parent is not null then 'You got the sale: open cards' else case o.kind when 'request' then 'New card request' else 'New sell offer' end end || ' for ' || coalesce(vname, o.vendor_id); -- never the code: whoever has it can open, change or cancel the request
  body := format(E'%s · %s card%s · %s %s\nPickup %s%s\n',
    regexp_replace(o.nickname, '[`*_~|<>@#]', '', 'g'), cards, case when cards = 1 then '' else 's' end,
    case o.kind when 'request' then 'estimate' else 'your offer' end, to_char(total, 'FM$999,990.00'),
    to_char(o.event_date, 'Dy Mon FMDD'), case when o.other_day then ' at ' || to_char(o.pickup_time::time, 'FMHH12:MI') || ' p.m. (asked for another day)' else '' end)
    || case when o.contact = 'none' then E'No messages wanted: not a priority\n'
         when o.contact is not null then format(E'Wants to talk on %s and has the code to send you\n', case o.contact when 'x' then 'X' when 'tiktok' then 'TikTok' else initcap(o.contact) end) else '' end
    -- the note itself stays on the vendor page: other people can see the Discord channel
    || case when nullif(trim(o.note), '') is not null then E'Left a note: read it on your vendor page\n' else '' end;
  for r in select * from order_lines where code = p_code order by n loop
    line := E'\n• ' || r.qty || 'x ' || coalesce(nullif(r.name, ''), case when r.card_id is null then 'Bulk cards' else 'Card #' || r.card_id end)
      || case r.ver when 'F' then ' (Foil)' else '' end || coalesce(' · ' || to_char(r.est * r.qty, 'FM$999,990.00'), '')
      || case when r.have = 0 then ' · on your Out of stock list' else '' end
      -- the rule that priced it; sent by the player's browser, so plain text only: no Discord formatting or pings
      || case when o.kind = 'sell' then coalesce(' · ' || nullif(left(regexp_replace(r.why, '[\r\n`*_~|<>@#]', '', 'g'), 80), ''), '') else '' end;
    exit when length(head) + length(body) + length(line) > room;
    body := body || line; shown := shown + 1;
  end loop;
  if shown < lines then body := body || format(E'\n…and %s more line%s on your vendor page', lines - shown, case when lines - shown = 1 then '' else 's' end); end if;
  return jsonb_build_object('head', head, 'body', body || E'\n\n' || link);
end $function$;

drop function if exists place_order(text, text, text, text, date, boolean, jsonb, text, text, text); -- replaced by the one with p_share; two versions would clash
CREATE OR REPLACE FUNCTION public.place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb, p_time text DEFAULT NULL::text, p_contact text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_share boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c text; i int := 0; l jsonb; fp numeric; gone boolean; mp numeric; h json := current_setting('request.headers', true)::json; v_who text;
begin
  if p_kind not in ('request','sell') then raise exception 'kind'; end if;
  if p_event < current_date or p_event > current_date + 60 then raise exception 'bad date'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 300 then raise exception 'bad lines'; end if;
  if not exists (select 1 from vendors where id = p_vendor and active and (p_kind = 'request' or buying)) then raise exception 'vendor'; end if;
  if exists (select 1 from vendors where id = p_vendor and p_event = any(away)) then
    raise exception 'This vendor can''t make it that day' using errcode = 'P0422'; end if;
  -- Showcase-only vendors: every requested card and version has to be in their showcase.
  if p_kind = 'request' and exists (select 1 from vendors where id = p_vendor and showcase_only)
     and exists (select 1 from jsonb_array_elements(p_lines) x where not exists (select 1 from vendor_stock s
       where s.vendor_id = p_vendor and s.added and s.card_id = (x->>'id')::int and s.ver = coalesce(x->>'ver', 'N'))) then
    raise exception 'This vendor only sells the cards in their showcase' using errcode = 'P0422'; end if;
  -- How the player wants to talk: Discord, one of the vendor's own socials, or 'none'. Null = an older page that didn't ask.
  if p_contact not in ('discord', 'none') and (p_contact not in ('instagram', 'facebook', 'x', 'tiktok')
     or not exists (select 1 from vendors where id = p_vendor and socials ? p_contact)) then raise exception 'contact'; end if;
  if nullif(trim(p_email), '') is not null and trim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'email'; end if;
  -- Another day: any day Kung Fu Tea Huntington is open (every day), from 6 p.m. until half an hour before closing (9 p.m., 10 p.m. Fri and Sat).
  if coalesce(p_other_day, false) then
    if p_kind <> 'request' or p_event <= (now() at time zone 'America/Edmonton')::date or p_time is null or p_time not in ('18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30')
       or p_time >= (case when extract(dow from p_event) in (5, 6) then '21:31' else '20:31' end) then raise exception 'bad pickup time'; end if;
  else p_time := null; end if;
  -- Send limit.
  v_who := encode(extensions.digest('kft-singles:' || coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), 'unknown'), 'sha256'), 'hex');
  delete from send_log where at < now() - interval '1 day';
  if (select count(*) from send_log where who = v_who and at > now() - interval '10 minutes') >= 5
     or (select count(*) from send_log where at > now() - interval '10 minutes') >= 60 then
    raise exception 'Too many sent from here. Please wait 10 minutes' using errcode = 'P0429';
  end if;
  insert into send_log (who) values (v_who);
  c := new_code(p_kind);
  if p_kind = 'request' then select v.min_price into mp from vendors v where v.id = p_vendor; end if;
  insert into orders (code, kind, vendor_id, nickname, event_date, other_day, pickup_time, contact, min_price, note, share) values (c, p_kind, p_vendor, left(trim(p_nick), 30), p_event, coalesce(p_other_day, false), p_time, p_contact, mp, case when p_kind = 'request' then nullif(left(trim(p_note), 300), '') end, p_kind = 'request' and not coalesce(p_other_day, false) and coalesce(p_share, false));
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    -- Only sell offers can have a line without a card (the bulk pile). NaN prices fail the range too.
    if (p_kind = 'request' and l->>'id' is null) or (l->>'id')::int <= 0 or coalesce(l->>'ver', 'N') not in ('N', 'F')
       or (l->>'est')::numeric not between 0 and 99999999 then raise exception 'bad card line'; end if;
    fp := null; gone := null;
    if p_kind = 'request' then select s.price, s.out into fp, gone from vendor_stock s where s.vendor_id = p_vendor and s.card_id = (l->>'id')::int and s.ver = coalesce(l->>'ver', 'N'); end if;
    insert into order_lines (code, n, card_id, ver, qty, est, why, name, firm, have, bring) values (c, i, (l->>'id')::int, coalesce(l->>'ver', 'N'), (l->>'qty')::int,
      coalesce(fp, case when l->>'est' is not null then greatest((l->>'est')::numeric, mp) end), left(l->>'why', 200), -- greatest() skips a null minimum
      left(regexp_replace(l->>'name', '[\r\n`*_~|<>@#]', '', 'g'), 80), fp is not null, case when gone then 0 end, gone is not true); -- a card on the vendor's Out of stock list starts at 0. Name: plain text only: no Discord formatting or pings
  end loop;
  if nullif(trim(p_email), '') is not null then insert into order_contacts values (c, lower(trim(p_email))); end if;
  return c;
end $function$;

CREATE OR REPLACE FUNCTION public.get_order(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('code', o.code, 'kind', o.kind, 'vendorId', o.vendor_id, 'vendor', v.name, 'nickname', o.nickname, 'event', o.event_date,
    'otherDay', o.other_day, 'time', o.pickup_time, 'status', o.status, 'confirm', o.confirm, 'askedAt', o.asked_at, 'repliedAt', o.replied_at, 'contact', o.contact, 'socials', v.socials, 'minPrice', o.min_price, 'reliable', v.reliable, 'away', o.event_date = any(v.away), 'awayDays', v.away, 'moved', o.moved, 'note', o.note, 'vendorNote', o.vendor_note,
    'share', o.share, 'offersEnd', case when exists (select 1 from open_offers f where f.code = o.code) then o.offers_end end,
    -- Other vendors' part of this request. `code` is that vendor's own code, not the player's.
    'others', (select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'vendorId', k.vendor_id, 'vendor', kv.name, 'socials', kv.socials, 'reliable', kv.reliable, 'minPrice', k.min_price, 'status', k.status, 'confirm', k.confirm, 'vendorNote', k.vendor_note,
        'lines', (select jsonb_agg(jsonb_build_object('n', l.n, 'of', l.of_n, 'id', l.card_id, 'ver', l.ver, 'qty', l.qty, 'est', l.est, 'have', line_have(l), 'dropped', l.dropped, 'released', l.released, 'firm', l.firm) order by l.n) from order_lines l where l.code = k.code)) order by k.created_at), '[]')
      from orders k join vendors kv on kv.id = k.vendor_id where k.parent = o.open_ref and k.status <> 'released'),
    'hasEmail', exists (select 1 from order_contacts k where k.code = o.code),
    'lines', (select jsonb_agg(jsonb_build_object('n', l.n, 'id', l.card_id, 'ver', l.ver, 'qty', l.qty, 'est', l.est, 'why', l.why, 'bring', l.bring,
                'have', line_have(l), 'set', l.have is not null or not l.bring, 'dropped', l.dropped, 'name', l.name, 'firm', l.firm) order by l.n) from order_lines l where l.code = o.code))
  from orders o join vendors v on v.id = o.vendor_id where o.code = upper(trim(p_code)) and o.parent is null $function$;

revoke all on function new_code(text), claimed_of(uuid, int), open_lines(text), offers_open(orders), card_list(jsonb), ping_open(text, text), lose_offers(text, text[], text, int), settle_offers(text), settle_all(), cap_have(), alert_text(text) from public, anon, authenticated;
revoke all on function open_cards(text), lost_cards(text), claimed_lines(text), offer_cards(text, uuid, jsonb, jsonb), release_card(text, int), ask_player(text) from public, anon;
grant execute on function open_cards(text), lost_cards(text), claimed_lines(text), offer_cards(text, uuid, jsonb, jsonb), release_card(text, int), ask_player(text) to authenticated;
revoke all on function confirm_pickup(text), cancel_order(text), drop_line(text, int), move_order(text, date), get_order(text), place_order(text, text, text, text, date, boolean, jsonb, text, text, text, boolean) from public;
grant execute on function confirm_pickup(text), cancel_order(text), drop_line(text, int), move_order(text, date), get_order(text), place_order(text, text, text, text, date, boolean, jsonb, text, text, text, boolean) to anon, authenticated;

-- Every 5 minutes: finished waits. Nightly: the scheduler's own log, which nothing else clears.
select cron.schedule('settle-offers', '*/5 * * * *', 'select public.settle_all()');
select cron.schedule('trim-job-log', '25 3 * * *', $$ delete from cron.job_run_details where end_time < now() - interval '7 days' $$);

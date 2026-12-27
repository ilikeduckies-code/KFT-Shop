-- KFTCG Singles: how the player wants to talk to the vendor about a request, and a note from each side. Run after check-lines.sql (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/contact.sql --yes
-- Only the choice is saved, never the player's username: the player starts the chat and gives their code.
-- These are the newest place_order, get_order and alert_text: don't re-run older files that define them after this one.
alter table orders add column if not exists contact text check (contact in ('discord', 'instagram', 'facebook', 'x', 'tiktok', 'none'));
alter table orders add column if not exists note text check (length(note) <= 300);         -- from the player
alter table orders add column if not exists vendor_note text check (length(vendor_note) <= 300);  -- from the vendor, shown to the player
grant select (contact, note, vendor_note) on orders to authenticated;  -- vendors read only listed columns
grant update (vendor_note) on orders to authenticated;                 -- vendor RLS policy "vendor closes orders" already limits rows

-- Minimum price per card (the vendor sets it; each request keeps the one it was sent with) and the Reliable badge.
-- Only Kung Fu Tea switches the badge on, here in SQL (vendors get no update grant on it): update vendors set reliable = true where id = 'j3';
alter table vendors add column if not exists min_price numeric(6,2) check (min_price > 0 and min_price <= 10);
alter table vendors add column if not exists reliable boolean not null default false;
alter table orders add column if not exists min_price numeric(6,2);
grant select (min_price, reliable), update (min_price) on vendors to authenticated;
-- Days the vendor can't come. Players can't pick them; requests already booked for one show a notice.
alter table vendors add column if not exists away date[] not null default '{}' check (cardinality(away) <= 100);
grant select (away), update (away) on vendors to authenticated;
grant select (min_price) on orders to authenticated;
create or replace view vendors_public as
  select id, name, blurb, buying, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value, collectr, socials, showcase_only, min_price, reliable, away from vendors where active;
grant select on vendors_public to anon, authenticated;
revoke insert, update, delete, truncate on vendors_public from anon, authenticated;

-- Player (by code): add another note while the request is open. Notes are dated and added below the last one, never replaced, so the vendor sees them all.
alter table orders drop constraint if exists orders_note_check; alter table orders add constraint orders_note_check check (length(note) <= 1500);
drop function if exists set_note(text, text);
create or replace function add_note(p_code text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare t text := left(trim(p_note), 300);
begin
  if coalesce(t, '') = '' then return; end if;
  update orders set note = concat_ws(E'\n', note, to_char(now() at time zone 'America/Edmonton', 'Mon FMDD') || ': ' || t)
    where code = upper(trim(p_code)) and status = 'open' and kind = 'request' and length(coalesce(note, '')) + length(t) < 1480;
  if not found then raise exception 'No room for more notes, or this request is closed'; end if;
end $$;
revoke execute on function add_note(text, text) from public; grant execute on function add_note(text, text) to anon, authenticated;

-- Notes go when the nickname goes, 2 years after pickup (replaces the job in retention.sql).
select cron.schedule('forget-nicknames', '20 3 * * *',
  $$ update orders set nickname = 'Removed', note = null, vendor_note = null where event_date < (now() at time zone 'America/Edmonton')::date - interval '2 years' and nickname <> 'Removed' $$);

drop function if exists place_order(text, text, text, text, date, boolean, jsonb, text);  -- replaced by the version with p_contact
CREATE OR REPLACE FUNCTION public.place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb, p_time text DEFAULT NULL::text, p_contact text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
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
  loop -- 6 characters, no look-alikes (0/O, 1/I/L)
    c := (case p_kind when 'request' then 'RB-' else 'SL-' end) ||
      (select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(b, k) % 31), 1), '') from (select extensions.gen_random_bytes(6) b) x, generate_series(0, 5) k);
    exit when not exists (select 1 from orders where code = c);
  end loop;
  if p_kind = 'request' then select v.min_price into mp from vendors v where v.id = p_vendor; end if;
  insert into orders (code, kind, vendor_id, nickname, event_date, other_day, pickup_time, contact, min_price, note) values (c, p_kind, p_vendor, left(trim(p_nick), 30), p_event, coalesce(p_other_day, false), p_time, p_contact, mp, case when p_kind = 'request' then nullif(left(trim(p_note), 300), '') end);
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    -- Only sell offers can have a line without a card (the bulk pile). NaN prices fail the range too.
    if (p_kind = 'request' and l->>'id' is null) or (l->>'id')::int <= 0 or coalesce(l->>'ver', 'N') not in ('N', 'F')
       or (l->>'est')::numeric not between 0 and 99999999 then raise exception 'bad card line'; end if;
    fp := null; gone := null;
    if p_kind = 'request' then select s.price, s.out into fp, gone from vendor_stock s where s.vendor_id = p_vendor and s.card_id = (l->>'id')::int and s.ver = coalesce(l->>'ver', 'N'); end if;
    insert into order_lines (code, n, card_id, ver, qty, est, why, name, firm, have, bring) values (c, i, (l->>'id')::int, coalesce(l->>'ver', 'N'), (l->>'qty')::int,
      coalesce(fp, case when l->>'est' is not null then greatest((l->>'est')::numeric, mp) end), left(l->>'why', 200), -- greatest() skips a null minimum
      left(regexp_replace(l->>'name', '[\r\n`*_~|<>@#]', '', 'g'), 80), fp is not null, case when gone then 0 end, gone is not true); -- a card the vendor marked out starts at 0. Name: plain text only: no Discord formatting or pings
  end loop;
  if nullif(trim(p_email), '') is not null then insert into order_contacts values (c, lower(trim(p_email))); end if;
  return c;
end $function$;
revoke execute on function place_order(text, text, text, text, date, boolean, jsonb, text, text, text) from public;
grant execute on function place_order(text, text, text, text, date, boolean, jsonb, text, text, text) to anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_order(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('code', o.code, 'kind', o.kind, 'vendorId', o.vendor_id, 'vendor', v.name, 'nickname', o.nickname, 'event', o.event_date,
    'otherDay', o.other_day, 'time', o.pickup_time, 'status', o.status, 'confirm', o.confirm, 'askedAt', o.asked_at, 'repliedAt', o.replied_at, 'contact', o.contact, 'socials', v.socials, 'minPrice', o.min_price, 'reliable', v.reliable, 'away', o.event_date = any(v.away), 'awayDays', v.away, 'moved', o.moved, 'note', o.note, 'vendorNote', o.vendor_note,
    'hasEmail', exists (select 1 from order_contacts k where k.code = o.code),
    'lines', (select jsonb_agg(jsonb_build_object('n', l.n, 'id', l.card_id, 'ver', l.ver, 'qty', l.qty, 'est', l.est, 'why', l.why, 'bring', l.bring,
                'have', line_have(l), 'set', l.have is not null or not l.bring, 'dropped', l.dropped, 'name', l.name, 'firm', l.firm) order by l.n) from order_lines l where l.code = o.code))
  from orders o join vendors v on v.id = o.vendor_id where o.code = upper(trim(p_code)) $function$;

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
  head := case o.kind when 'request' then 'New card request' else 'New sell offer' end || ' for ' || coalesce(vname, o.vendor_id); -- never the code: whoever has it can open, change or cancel the request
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
      || case when r.have = 0 then ' · you marked this out' else '' end
      -- the rule that priced it; sent by the player's browser, so plain text only: no Discord formatting or pings
      || case when o.kind = 'sell' then coalesce(' · ' || nullif(left(regexp_replace(r.why, '[\r\n`*_~|<>@#]', '', 'g'), 80), ''), '') else '' end;
    exit when length(head) + length(body) + length(line) > room;
    body := body || line; shown := shown + 1;
  end loop;
  if shown < lines then body := body || format(E'\n…and %s more line%s on your vendor page', lines - shown, case when lines - shown = 1 then '' else 's' end); end if;
  return jsonb_build_object('head', head, 'body', body || E'\n\n' || link);
end $function$;

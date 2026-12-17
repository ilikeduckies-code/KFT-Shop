-- KFT Singles: a pickup day and time when the player asks for another day. Run after limits.sql (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/pickup.sql --yes
alter table orders add column if not exists pickup_time text check (pickup_time in ('18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'));
grant select (pickup_time) on orders to authenticated;  -- vendors read only listed columns
drop function if exists place_order(text, text, text, text, date, boolean, jsonb);  -- replaced by the version with p_time

create or replace function place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb, p_time text default null)
returns text language plpgsql security definer set search_path = public as $$
declare c text; i int := 0; l jsonb; fp numeric; h json := current_setting('request.headers', true)::json; v_who text;
begin
  if p_kind not in ('request','sell') then raise exception 'kind'; end if;
  if p_event < current_date or p_event > current_date + 60 then raise exception 'bad date'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 300 then raise exception 'bad lines'; end if;
  if not exists (select 1 from vendors where id = p_vendor and active and (p_kind = 'request' or buying)) then raise exception 'vendor'; end if;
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
  insert into orders (code, kind, vendor_id, nickname, event_date, other_day, pickup_time) values (c, p_kind, p_vendor, left(trim(p_nick), 30), p_event, coalesce(p_other_day, false), p_time);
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

create or replace function alert_text(p_code text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o orders; cards int; total numeric; head text; body text; line text; shown int := 0; lines int; r record;
  link text := 'https://shop.kungfuteacalgary.ca/singles/vendor.html';
  room int := 1900; -- leaves room for the "more" line, the link and the bold markers
begin
  select * into o from orders where code = p_code;
  select coalesce(sum(qty), 0), coalesce(sum(est * qty), 0), count(*) into cards, total, lines from order_lines where code = p_code;
  head := case o.kind when 'request' then 'New card request' else 'New sell offer' end || ' · ' || o.code;
  body := format(E'%s · %s card%s · %s %s\nPickup %s%s\n',
    regexp_replace(o.nickname, '[`*_~|<>@#]', '', 'g'), cards, case when cards = 1 then '' else 's' end,
    case o.kind when 'request' then 'estimate' else 'your offer' end, to_char(total, 'FM$999,990.00'),
    to_char(o.event_date, 'Dy Mon FMDD'), case when o.other_day then ' at ' || to_char(o.pickup_time::time, 'FMHH12:MI') || ' p.m. (asked for another day)' else '' end);
  for r in select * from order_lines where code = p_code order by n loop
    line := E'\n• ' || r.qty || 'x ' || coalesce(nullif(r.name, ''), case when r.card_id is null then 'Bulk cards' else 'Card #' || r.card_id end)
      || case r.ver when 'F' then ' (Foil)' else '' end || coalesce(' · ' || to_char(r.est * r.qty, 'FM$999,990.00'), '');
    exit when length(head) + length(body) + length(line) > room;
    body := body || line; shown := shown + 1;
  end loop;
  if shown < lines then body := body || format(E'\n…and %s more line%s on your vendor page', lines - shown, case when lines - shown = 1 then '' else 's' end); end if;
  return jsonb_build_object('head', head, 'body', body || E'\n\n' || link);
end $$;

create or replace function get_order(p_code text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', o.code, 'kind', o.kind, 'vendorId', o.vendor_id, 'vendor', v.name, 'nickname', o.nickname, 'event', o.event_date,
    'otherDay', o.other_day, 'time', o.pickup_time, 'status', o.status, 'confirm', o.confirm, 'askedAt', o.asked_at, 'repliedAt', o.replied_at,
    'hasEmail', exists (select 1 from order_contacts k where k.code = o.code),
    'lines', (select jsonb_agg(jsonb_build_object('n', l.n, 'id', l.card_id, 'ver', l.ver, 'qty', l.qty, 'est', l.est, 'why', l.why, 'bring', l.bring,
                'have', line_have(l), 'set', l.have is not null or not l.bring, 'dropped', l.dropped, 'name', l.name, 'firm', l.firm) order by l.n) from order_lines l where l.code = o.code))
  from orders o join vendors v on v.id = o.vendor_id where o.code = upper(trim(p_code)) $$;

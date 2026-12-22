-- Vendor setting: only sell the cards in my showcase. Run after socials.sql and pickup.sql (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/showcase-only.sql --yes
alter table vendors add column if not exists showcase_only boolean not null default false;
grant select (showcase_only) on vendors to authenticated; grant update (showcase_only) on vendors to authenticated;

create or replace view vendors_public as
  select id, name, blurb, buying, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value, collectr, socials, showcase_only from vendors where active;
grant select on vendors_public to anon, authenticated;
revoke insert, update, delete, truncate on vendors_public from anon, authenticated;

-- place_order as in pickup.sql, plus the showcase-only check.
CREATE OR REPLACE FUNCTION public.place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb, p_time text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c text; i int := 0; l jsonb; fp numeric; h json := current_setting('request.headers', true)::json; v_who text;
begin
  if p_kind not in ('request','sell') then raise exception 'kind'; end if;
  if p_event < current_date or p_event > current_date + 60 then raise exception 'bad date'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 300 then raise exception 'bad lines'; end if;
  if not exists (select 1 from vendors where id = p_vendor and active and (p_kind = 'request' or buying)) then raise exception 'vendor'; end if;
  -- Showcase-only vendors: every requested card and version has to be in their showcase.
  if p_kind = 'request' and exists (select 1 from vendors where id = p_vendor and showcase_only)
     and exists (select 1 from jsonb_array_elements(p_lines) x where not exists (select 1 from vendor_stock s
       where s.vendor_id = p_vendor and s.added and s.card_id = (x->>'id')::int and s.ver = coalesce(x->>'ver', 'N'))) then
    raise exception 'This vendor only sells the cards in their showcase' using errcode = 'P0422'; end if;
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
end $function$;

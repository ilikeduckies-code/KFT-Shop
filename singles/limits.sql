-- KFT Singles: harder-to-guess codes and a send limit. Run after showcase.sql (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/limits.sql --yes
-- Codes: 6 characters from 31 (~887 million) instead of 4 (~923 thousand), so they can't be guessed by script. Old codes keep working.
-- Limit: 5 requests or offers per visitor per 10 minutes, 60 site-wide. Visitors are told apart by a one-way hash of the
-- address Cloudflare reports (cf-connecting-ip, which a visitor can't set), kept one day.

create table if not exists send_log (who text not null, at timestamptz not null default now());
create index if not exists send_log_at on send_log (at);
alter table send_log enable row level security;  -- no policies: only place_order (security definer) touches it
revoke all on send_log from anon, authenticated;

create or replace function place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare c text; i int := 0; l jsonb; fp numeric; h json := current_setting('request.headers', true)::json; v_who text;
begin
  if p_kind not in ('request','sell') then raise exception 'kind'; end if;
  if p_event < current_date or p_event > current_date + 60 then raise exception 'bad date'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 300 then raise exception 'bad lines'; end if;
  if not exists (select 1 from vendors where id = p_vendor and active and (p_kind = 'request' or buying)) then raise exception 'vendor'; end if;
  if nullif(trim(p_email), '') is not null and trim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'email'; end if;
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

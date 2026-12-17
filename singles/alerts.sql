-- KFT Singles: vendor alerts for new requests and sell offers. Run after schema.sql:
--   npx supabase db query --remote=<ref> -f singles/alerts.sql --yes
-- A vendor picks any of Discord and email (vendors.notify, multi-select). Where each goes is set by Kung Fu Tea only:
--   update vendors set notify_discord = '<Discord webhook URL>', notify_email = '<email>' where id = 'j3';
-- Email sends through Resend; it stays off until Kung Fu Tea stores a key: select vault.create_secret('<key>', 'resend_api_key');
-- Player emails are never in an alert.

create extension if not exists pg_net with schema extensions;

-- notify: one choice → a set of choices; notify_to → one hidden destination per channel. Safe to run again.
do $$ begin
  if (select data_type from information_schema.columns where table_name = 'vendors' and column_name = 'notify') = 'text' then
    alter table vendors drop constraint if exists vendors_notify_check;
    alter table vendors alter column notify drop default;
    alter table vendors alter column notify type text[] using array[notify];
    alter table vendors alter column notify set default '{discord}';
    alter table vendors add constraint vendors_notify_check check (notify <@ array['discord','email']::text[]);
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'vendors' and column_name = 'notify_to') then
    alter table vendors rename column notify_to to notify_discord;
  end if;
end $$;
alter table vendors add column if not exists notify_email text;
revoke select (notify_discord, notify_email) on vendors from anon, authenticated;
grant select (notify) on vendors to authenticated; grant update (notify) on vendors to authenticated;

-- Card names travel with each line so alerts (and later the vendor's sheet) can list them; the database has no card table.
alter table order_lines add column if not exists name text;

create or replace function place_order(p_kind text, p_vendor text, p_nick text, p_email text, p_event date, p_other_day boolean, p_lines jsonb)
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
    insert into order_lines (code, n, card_id, ver, qty, est, why, name) values (c, i, (l->>'id')::int, coalesce(l->>'ver', 'N'), (l->>'qty')::int, (l->>'est')::numeric, left(l->>'why', 200),
      left(regexp_replace(l->>'name', '[\r\n`*_~|<>@#]', '', 'g'), 80)); -- plain text only: no Discord formatting or pings
  end loop;
  if nullif(trim(p_email), '') is not null then insert into order_contacts values (c, lower(trim(p_email))); end if;
  return c;
end $$;

-- The alert text for one order: {head, body}. Body always ends with the vendor page link; card lines stop before Discord's 2000-character cap.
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
    to_char(o.event_date, 'Dy Mon FMDD'), case when o.other_day then ' (asked for another day)' else '' end);
  for r in select * from order_lines where code = p_code order by n loop
    line := E'\n• ' || r.qty || 'x ' || coalesce(nullif(r.name, ''), case when r.card_id is null then 'Bulk cards' else 'Card #' || r.card_id end)
      || case r.ver when 'F' then ' (Foil)' else '' end || coalesce(' · ' || to_char(r.est * r.qty, 'FM$999,990.00'), '');
    exit when length(head) + length(body) + length(line) > room;
    body := body || line; shown := shown + 1;
  end loop;
  if shown < lines then body := body || format(E'\n…and %s more line%s on your vendor page', lines - shown, case when lines - shown = 1 then '' else 's' end); end if;
  return jsonb_build_object('head', head, 'body', body || E'\n\n' || link);
end $$;
revoke all on function alert_text(text) from public, anon, authenticated;

create or replace function notify_vendor() returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v vendors; key text; t jsonb; head text; body text;
begin -- everything inside the exception guard below, so an alert can never block an order
  t := alert_text(new.code); head := t->>'head'; body := t->>'body';
  select * into v from vendors where id = new.vendor_id;
  if 'discord' = any(v.notify) and v.notify_discord like 'https://discord.com/api/webhooks/%' then
    perform net.http_post(v.notify_discord, jsonb_build_object('username', 'KFT Singles', 'content', '**' || head || E'**\n' || body,
        'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)),
      headers := '{"Content-Type":"application/json"}'::jsonb);
  end if;
  select decrypted_secret into key from vault.decrypted_secrets where name = 'resend_api_key';
  if 'email' = any(v.notify) and v.notify_email is not null and key is not null then
    perform net.http_post('https://api.resend.com/emails',
      jsonb_build_object('from', 'KFT Singles <singles@kungfuteacalgary.ca>', 'reply_to', 'kftcgshop@gmail.com',
        'to', jsonb_build_array(v.notify_email), 'subject', head, 'text', body),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key));
  end if;
  return null;
exception when others then
  raise warning 'notify_vendor %: %', new.code, sqlerrm; -- an alert must never block an order
  return null;
end $$;
revoke all on function notify_vendor() from public, anon, authenticated;

-- Runs at commit, after place_order has added the lines.
drop trigger if exists orders_notify on orders;
create constraint trigger orders_notify after insert on orders deferrable initially deferred for each row execute function notify_vendor();


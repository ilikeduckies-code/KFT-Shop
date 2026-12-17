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

create or replace function notify_vendor() returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v vendors; cards int; total numeric; key text; head text; body text;
  link text := 'https://shop.kungfuteacalgary.ca/singles/vendor.html';
begin
  select * into v from vendors where id = new.vendor_id;
  select coalesce(sum(qty), 0), coalesce(sum(est * qty), 0) into cards, total from order_lines where code = new.code;
  head := case new.kind when 'request' then 'New card request' else 'New sell offer' end || ' · ' || new.code;
  body := format(E'%s · %s card%s · %s %s\nPickup %s%s\n%s',
    new.nickname, cards, case when cards = 1 then '' else 's' end,
    case new.kind when 'request' then 'estimate' else 'your offer' end, to_char(total, 'FM$999,990.00'),
    to_char(new.event_date, 'Dy Mon FMDD'), case when new.other_day then ' (asked for another day)' else '' end, link);
  if 'discord' = any(v.notify) and v.notify_discord like 'https://discord.com/api/webhooks/%' then
    perform net.http_post(v.notify_discord, jsonb_build_object('username', 'KFT Singles', 'content', '**' || head || E'**\n' || body),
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


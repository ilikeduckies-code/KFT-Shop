-- KFTCG Singles: players move a request to another night, and vendors mark cards they're out of. Run before contact.sql (safe to run again):
--   npx supabase db query --remote=<ref> -f singles/move.sql --yes
-- This is the newest notify_reply: don't re-run confirm.sql after this one.
alter table orders add column if not exists moved int not null default 0;
grant select (moved) on orders to authenticated;  -- the vendor page reads every column, so a missing grant breaks it
alter table vendor_stock add column if not exists out boolean not null default false;  -- the vendor has no copies: players are told, and requests start it at 0

-- Player (by code): another day for an open request or sell offer. Three moves at most. The vendor confirms the cards again for the new night.
create or replace function move_order(p_code text, p_event date) returns void language plpgsql security definer set search_path = public as $$
declare o orders; today date := (now() at time zone 'America/Edmonton')::date;
begin
  select * into o from orders where code = upper(trim(p_code)) and status = 'open' for update;
  if not found or o.event_date < today then raise exception 'This request is closed or its night has passed' using errcode = 'P0422'; end if;
  if o.moved >= 3 then raise exception 'This request has already moved 3 times' using errcode = 'P0422'; end if;
  if p_event is null or p_event <= today or p_event > today + 60 or p_event = o.event_date then raise exception 'bad date'; end if;
  if exists (select 1 from vendors where id = o.vendor_id and p_event = any(away)) then raise exception 'This vendor can''t make it that day' using errcode = 'P0422'; end if;
  update orders set event_date = p_event, other_day = false, pickup_time = null, moved = moved + 1, confirm = null, asked_at = null, replied_at = null where code = o.code;
end $$;
revoke all on function move_order(text, date) from public; grant execute on function move_order(text, date) to anon, authenticated;

-- Tell the vendor's Discord about the player's reply or move. Never the code: whoever has it can open, change or cancel the request.
create or replace function notify_reply() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; tot numeric; who text := regexp_replace(new.nickname, '[`*_~|<>@#]', '', 'g');
begin
  select coalesce(sum(line_have(l)), 0), coalesce(sum(l.est * line_have(l)), 0) into n, tot from order_lines l where l.code = new.code;
  if new.event_date <> old.event_date then
    perform ping_vendor(new.vendor_id, format(E'**%s moved a %s to %s**\nIt was %s · %s card%s · estimate %s\n%shttps://shop.kungfuteacalgary.ca/singles/vendor.html',
      who, case new.kind when 'sell' then 'sell offer' else 'request' end, to_char(new.event_date, 'Dy Mon FMDD'), to_char(old.event_date, 'Dy Mon FMDD'),
      n, case when n = 1 then '' else 's' end, to_char(tot, 'FM$999,990.00'), case new.kind when 'request' then E'Please confirm the cards again for the new night.\n' else '' end));
  elsif new.confirm = 'yes' and old.confirm is distinct from 'yes' then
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
create trigger orders_reply after update of confirm, status, event_date on orders for each row execute function notify_reply();

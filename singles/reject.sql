-- Vendors can reject a sell offer (status 'rejected'), and Discord alerts name the vendor and, on sell offers, the rule that priced each card.
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('open', 'done', 'noshow', 'cancelled', 'unfilled', 'rejected'));

create or replace function alert_text(p_code text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o orders; vname text; cards int; total numeric; head text; body text; line text; shown int := 0; lines int; r record;
  link text := 'https://shop.kungfuteacalgary.ca/singles/vendor.html';
  room int := 1900; -- leaves room for the "more" line, the link and the bold markers
begin
  select * into o from orders where code = p_code;
  select name into vname from vendors where id = o.vendor_id;
  select coalesce(sum(qty), 0), coalesce(sum(est * qty), 0), count(*) into cards, total, lines from order_lines where code = p_code;
  head := case o.kind when 'request' then 'New card request' else 'New sell offer' end || ' for ' || coalesce(vname, o.vendor_id) || ' · ' || o.code;
  body := format(E'%s · %s card%s · %s %s\nPickup %s%s\n',
    regexp_replace(o.nickname, '[`*_~|<>@#]', '', 'g'), cards, case when cards = 1 then '' else 's' end,
    case o.kind when 'request' then 'estimate' else 'your offer' end, to_char(total, 'FM$999,990.00'),
    to_char(o.event_date, 'Dy Mon FMDD'), case when o.other_day then ' at ' || to_char(o.pickup_time::time, 'FMHH12:MI') || ' p.m. (asked for another day)' else '' end);
  for r in select * from order_lines where code = p_code order by n loop
    line := E'\n• ' || r.qty || 'x ' || coalesce(nullif(r.name, ''), case when r.card_id is null then 'Bulk cards' else 'Card #' || r.card_id end)
      || case r.ver when 'F' then ' (Foil)' else '' end || coalesce(' · ' || to_char(r.est * r.qty, 'FM$999,990.00'), '')
      -- the rule that priced it; sent by the player's browser, so plain text only: no Discord formatting or pings
      || case when o.kind = 'sell' then coalesce(' · ' || nullif(left(regexp_replace(r.why, '[\r\n`*_~|<>@#]', '', 'g'), 80), ''), '') else '' end;
    exit when length(head) + length(body) + length(line) > room;
    body := body || line; shown := shown + 1;
  end loop;
  if shown < lines then body := body || format(E'\n…and %s more line%s on your vendor page', lines - shown, case when lines - shown = 1 then '' else 's' end); end if;
  return jsonb_build_object('head', head, 'body', body || E'\n\n' || link);
end $$;
revoke all on function alert_text(text) from public, anon, authenticated;

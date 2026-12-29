-- KFTCG Singles: when a vendor first confirmed a request, for the timing on the owner's "All vendors" tab.
-- Run after showcase.sql (this holds the newest ask_player):  npx supabase db query --remote=<ref> -f singles/counted.sql --yes   (safe to run again)

-- Never replaced or cleared: asked_at restarts on "Confirm again" and when the player moves the request.
alter table orders add column if not exists counted_at timestamptz;
-- Older requests only have the latest confirm, so their time can read longer than it was.
update orders set counted_at = asked_at where counted_at is null and asked_at is not null;

create or replace function ask_player(p_code text) returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select coalesce(sum(line_have(l)), 0) into n from order_lines l where l.code = upper(trim(p_code));
  update orders set confirm = 'asked', asked_at = now(), counted_at = coalesce(counted_at, now()), replied_at = null,
      status = case when n = 0 then 'unfilled' else status end, closed_at = case when n = 0 then now() else closed_at end
    where code = upper(trim(p_code)) and status = 'open' and kind = 'request' and my_vendor(vendor_id);
  if not found then raise exception 'not your open request'; end if;
end $$;
revoke all on function ask_player(text) from public, anon; grant execute on function ask_player(text) to authenticated;

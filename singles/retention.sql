-- Privacy policy: nicknames removed 2 years after the pickup day (decided 2026-12-17). Nightly at 3:20 UTC.
select cron.schedule('forget-nicknames', '20 3 * * *',
  $$ update orders set nickname = 'Removed' where event_date < (now() at time zone 'America/Edmonton')::date - interval '2 years' and nickname <> 'Removed' $$);

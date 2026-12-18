-- Vendor socials (Instagram, TikTok, YouTube…), set by the vendor and shown to players.
-- Only https links under known keys, so nothing like javascript: or other markup can get onto a public page.
alter table vendors add column if not exists socials jsonb not null default '{}';
alter table vendors drop constraint if exists vendors_socials_check;
alter table vendors add constraint vendors_socials_check check (
  jsonb_typeof(socials) = 'object'
  and socials - array['instagram', 'tiktok', 'youtube', 'facebook', 'x', 'twitch', 'discord', 'website'] = '{}'::jsonb
  and not jsonb_path_exists(socials, '$.* ? (@.type() != "string" || !(@ like_regex "^https://[^\\s<>\"''`]{4,200}$"))'));
grant select (socials) on vendors to authenticated; grant update (socials) on vendors to authenticated;

create or replace view vendors_public as
  select id, name, blurb, buying, terms_text, terms_pays, terms_condition, default_pay_type, default_pay_value, collectr, socials from vendors where active;
grant select on vendors_public to anon, authenticated;
revoke insert, update, delete, truncate on vendors_public from anon, authenticated;

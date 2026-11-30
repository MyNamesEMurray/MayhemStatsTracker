-- Tell imported games apart from games players contributed themselves.
--
-- Most of the database comes from imports: the one-time seed of 24 August 2026
-- and later ones, made by the maintainer from other players' match histories.
-- Those games count in every stat, but they are not contributors opting in, so
-- the Community page shows them separately.
--
-- An import token is any token in stats.seed_tokens (the August seed and the
-- first November import, backfilled below) or whose text starts with 5eed,
-- which is how the import script names the tokens it makes. A game is imported
-- when every token that contributed it is an import token, so a game a player
-- later contributes themselves counts as theirs.

create table stats.seed_tokens (
  contributor_token uuid primary key,
  note text
);
alter table stats.seed_tokens enable row level security;

create function stats.is_seed_token(t uuid) returns boolean
language sql stable as $$
  select t::text like '5eed%'
      or exists (select 1 from stats.seed_tokens s where s.contributor_token = t)
$$;

alter table public.matches add column imported boolean not null default false;

insert into stats.seed_tokens (contributor_token, note)
select contributor_token, 'seed 2026-08-24'
  from public.contributions
 group by contributor_token
having min(created_at)::date = date '2026-08-24'
on conflict do nothing;

insert into stats.seed_tokens (contributor_token, note)
select contributor_token, 'import 2026-11-30'
  from public.contributions
 where created_at >= timestamptz '2026-11-30 03:00:00+00'
   and contributor_token::text not like '5eed%'
 group by contributor_token
having count(*) >= 690
on conflict do nothing;

-- Recomputes the flag for every game. Cheap: the function runs once per token,
-- not once per contribution.
create function stats.retag_imported() returns integer
language plpgsql as $$
declare
  n integer;
begin
  with tok as (
    select contributor_token as t, stats.is_seed_token(contributor_token) as s
      from (select distinct contributor_token from public.contributions) d
  ),
  agg as (
    select c.platform, c.game_id, bool_and(tok.s) as all_seed
      from public.contributions c
      join tok on tok.t = c.contributor_token
     group by c.platform, c.game_id
  )
  update public.matches m
     set imported = a.all_seed
    from agg a
   where a.platform = m.platform
     and a.game_id = m.game_id
     and m.imported is distinct from a.all_seed;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function stats.is_seed_token(uuid) from public, anon, authenticated;
revoke all on function stats.retag_imported() from public, anon, authenticated;

select stats.retag_imported();

create or replace view public.community_games_per_day as
select (to_timestamp((game_creation / 1000)::double precision))::date as day,
       (count(*))::integer as games,
       (count(*) filter (where imported))::integer as imported_games
  from public.matches
 group by (to_timestamp((game_creation / 1000)::double precision))::date
 order by (to_timestamp((game_creation / 1000)::double precision))::date;

-- The contributor numbers without the import tokens, which would otherwise
-- make up most of "contributors" and nearly all of the median.
create materialized view stats.community_origin as
with per_token as (
  select contributor_token, count(*) as n, min(created_at) as first_at,
         stats.is_seed_token(contributor_token) as seed
    from public.contributions
   group by contributor_token
)
select
  (select count(*)::int from public.matches where imported) as imported_games,
  (select count(*)::int from per_token where not seed) as organic_contributors,
  (select count(*)::int from per_token
    where not seed and first_at >= now() - interval '30 days') as new_organic_contributors_30d,
  coalesce(
    (select percentile_cont(0.5) within group (order by n) from per_token where not seed),
    0
  )::int as organic_median_games,
  1 as singleton;

create unique index community_origin_key on stats.community_origin (singleton);

create or replace view public.community_origin as
select imported_games, organic_contributors, new_organic_contributors_30d, organic_median_games
  from stats.community_origin;

select cron.schedule('retag-imported', '7 * * * *', $$select stats.retag_imported()$$);
select cron.schedule(
  'refresh-community-origin',
  '*/5 * * * *',
  $$refresh materialized view concurrently stats.community_origin$$
);

-- Added by hand in production after this migration ran: the last, partial
-- token of the first November import (449 games) fell under the 690-game rule
-- above. Recorded here so a rebuilt database matches.
insert into stats.seed_tokens (contributor_token, note)
values ('c225b15c-ba81-447a-88e7-594701ab583e', 'import 2026-11-30')
on conflict do nothing;
select stats.retag_imported();

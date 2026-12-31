-- The data portal at mayhemstats.com/data/: accounts, API keys, data requests,
-- and the de-identified match records an approved request can read.
--
-- Everything here is service-role only. Signing in gives a visitor the
-- `authenticated` role, which can reach none of these tables or functions: the
-- data-portal and data-api edge functions are the only way in.

create table public.data_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  github_id text not null unique,
  github_login text not null,
  terms_version text,
  terms_accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- Kept apart from the account, so deleting an account and signing in again
-- does not lift a block
create table public.data_blocks (
  github_id text primary key,
  created_at timestamptz not null default now()
);

-- Only a hash is stored: a key is shown once, when it is made
create table public.data_keys (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.data_accounts (user_id) on delete cascade,
  key_hash text not null unique,
  key_hint text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index data_keys_one_live on public.data_keys (user_id) where revoked_at is null;

create table public.data_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.data_accounts (user_id) on delete cascade,
  kind text not null check (kind in ('matches', 'custom')),
  use_type text not null check (use_type in ('free_tool', 'research', 'content', 'personal')),
  project_name text not null check (length(project_name) between 2 and 100),
  project_url text check (length(project_url) <= 300),
  purpose text not null check (length(purpose) between 20 and 2000),
  patches text[] not null default '{}',
  champion_id integer,
  record_count integer check (record_count between 1 and 5000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'denied', 'revoked', 'cancelled')),
  note text check (length(note) <= 1000),
  delivered integer,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  expires_at timestamptz,
  check (kind <> 'matches' or (record_count is not null and cardinality(patches) between 1 and 5))
);
create unique index data_requests_one_pending on public.data_requests (user_id)
  where status = 'pending';
create index data_requests_user on public.data_requests (user_id, created_at desc);

-- The records an approved request may read, already stripped when they are
-- written. The API reads match_id and record and nothing else.
--
-- platform and game_id stay behind so that a contributor deleting their games
-- deletes them from here too. match_id is random per request, so two requests
-- holding the same game cannot be matched up by it.
create table public.data_request_matches (
  request_id uuid not null references public.data_requests (id) on delete cascade,
  match_id uuid not null default gen_random_uuid(),
  platform text not null,
  game_id bigint not null,
  record jsonb not null,
  primary key (request_id, match_id),
  foreign key (platform, game_id) references public.matches (platform, game_id) on delete cascade
);
create index data_request_matches_source on public.data_request_matches (platform, game_id);

-- One row per API call: the usage log, and what the rate limit counts
create table public.data_usage (
  user_id uuid not null references public.data_accounts (user_id) on delete cascade,
  at timestamptz not null default clock_timestamp(),
  endpoint text not null
);
create index data_usage_user on public.data_usage (user_id, at desc);
create index data_usage_at on public.data_usage (at);

alter table public.data_accounts enable row level security;
alter table public.data_blocks enable row level security;
alter table public.data_keys enable row level security;
alter table public.data_requests enable row level security;
alter table public.data_request_matches enable row level security;
alter table public.data_usage enable row level security;
revoke all on public.data_accounts, public.data_blocks, public.data_keys, public.data_requests,
  public.data_request_matches, public.data_usage from public, anon, authenticated;
grant select, insert, update, delete on public.data_accounts, public.data_blocks,
  public.data_keys, public.data_requests, public.data_request_matches, public.data_usage
  to service_role;

-- Swaps in a new key, retiring the old one in the same step
create function public.data_key_create(p_user uuid, p_hash text, p_hint text) returns void
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.data_accounts where user_id = p_user for update;
  update public.data_keys set revoked_at = now() where user_id = p_user and revoked_at is null;
  insert into public.data_keys (user_id, key_hash, key_hint) values (p_user, p_hash, p_hint);
end;
$$;

-- Checks a key, applies the rate limit and logs the call. The account row is
-- locked so that parallel calls cannot all read the count before any is added.
create function public.data_api_authorize(p_hash text, p_endpoint text, p_terms text)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_user uuid;
  v_terms text;
  v_blocked boolean;
  v_minute integer;
  v_day integer;
begin
  select a.user_id, a.terms_version,
         exists (select 1 from public.data_blocks b where b.github_id = a.github_id)
    into v_user, v_terms, v_blocked
    from public.data_keys k
    join public.data_accounts a on a.user_id = k.user_id
   where k.key_hash = p_hash and k.revoked_at is null
     for update of a;
  if v_user is null then return jsonb_build_object('error', 'invalid_key'); end if;
  if v_blocked then return jsonb_build_object('error', 'blocked'); end if;
  if v_terms is distinct from p_terms then return jsonb_build_object('error', 'terms'); end if;

  select count(*) filter (where at > clock_timestamp() - interval '1 minute'), count(*)
    into v_minute, v_day
    from public.data_usage
   where user_id = v_user and at > clock_timestamp() - interval '1 day';
  if v_day >= 2000 then
    return jsonb_build_object('error', 'rate_limited', 'retry_after', 3600);
  end if;
  if v_minute >= 60 then
    return jsonb_build_object('error', 'rate_limited', 'retry_after', 60);
  end if;

  insert into public.data_usage (user_id, endpoint) values (v_user, p_endpoint);
  return jsonb_build_object('user_id', v_user);
end;
$$;

-- One page of an approved request's records. Empty results and a request that
-- is not this user's, not approved or expired are told apart by `allowed`.
create function public.data_request_page(p_request uuid, p_user uuid, p_after uuid, p_limit integer)
returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'allowed', exists (
      select 1 from public.data_requests r
       where r.id = p_request and r.user_id = p_user and r.kind = 'matches'
         and r.status = 'approved' and r.expires_at > now()),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('match_id', page.match_id) || page.record
                       order by page.match_id)
        from (
          select m.match_id, m.record
            from public.data_request_matches m
            join public.data_requests r on r.id = m.request_id
           where m.request_id = p_request and r.user_id = p_user
             and r.status = 'approved' and r.expires_at > now()
             and (p_after is null or m.match_id > p_after)
           order by m.match_id
           limit least(greatest(p_limit, 1), 500)
        ) page), '[]'::jsonb));
$$;

-- Approve, deny or revoke. Approving a match request copies a random sample of
-- games, stripped to what the privacy policy lists: no region, game id or
-- time, length to the minute, gold to the nearest hundred, and players ordered
-- by champion so that lobby order does not carry over.
create function public.data_request_decide(
  p_request uuid, p_decision text, p_note text, p_count integer
) returns text
language plpgsql set search_path = '' as $$
declare
  r public.data_requests;
  n integer;
begin
  select * into r from public.data_requests where id = p_request for update;
  if not found then return 'not found'; end if;

  if p_decision = 'revoke' then
    if r.status <> 'approved' then return 'only an approved request can be revoked'; end if;
    delete from public.data_request_matches where request_id = p_request;
    update public.data_requests
       set status = 'revoked', note = coalesce(p_note, note), reviewed_at = now()
     where id = p_request;
    return 'ok';
  end if;

  if r.status <> 'pending' then return 'already ' || r.status; end if;

  if p_decision = 'deny' then
    update public.data_requests
       set status = 'denied', note = p_note, reviewed_at = now()
     where id = p_request;
    return 'ok';
  end if;
  if p_decision is distinct from 'approve' then return 'bad decision'; end if;

  if r.kind = 'matches' then
    insert into public.data_request_matches (request_id, platform, game_id, record)
    select p_request, m.platform, m.game_id,
           jsonb_build_object(
             'patch', m.game_version,
             'minutes', round(m.game_duration / 60.0)::integer,
             'players', (
               select jsonb_agg(jsonb_build_object(
                        'team', case when p.team_id = 100 then 1 else 2 end,
                        'champion_id', p.champion_id,
                        'win', p.win,
                        'kills', p.kills,
                        'deaths', p.deaths,
                        'assists', p.assists,
                        'gold', round(p.gold_earned, -2),
                        'items', to_jsonb(array_remove(array_remove(array[
                          p.item0, p.item1, p.item2, p.item3, p.item4, p.item5, p.item6
                        ], null), 0)),
                        'augments', coalesce((
                          select jsonb_agg(a.augment_id order by a.slot)
                            from public.match_participant_augments a
                           where a.platform = p.platform and a.game_id = p.game_id
                             and a.participant_id = p.participant_id), '[]'::jsonb)
                      ) order by p.team_id, p.champion_id)
                 from public.match_participants p
                where p.platform = m.platform and p.game_id = m.game_id))
      from (
        select g.platform, g.game_id, g.game_version, g.game_duration
          from public.matches g
         where g.queue_id = 2400 and g.game_version = any (r.patches)
           and (r.champion_id is null or exists (
             select 1 from public.match_participants c
              where c.platform = g.platform and c.game_id = g.game_id
                and c.champion_id = r.champion_id))
         order by random()
         limit least(r.record_count, coalesce(p_count, r.record_count))
      ) m;
    get diagnostics n = row_count;
    if n = 0 then return 'no games match this request'; end if;
  end if;

  update public.data_requests
     set status = 'approved', note = p_note, delivered = n, reviewed_at = now(),
         expires_at = now() + interval '90 days'
   where id = p_request;
  return 'ok';
end;
$$;

revoke all on function public.data_key_create(uuid, text, text) from public, anon, authenticated;
revoke all on function public.data_api_authorize(text, text, text) from public, anon, authenticated;
revoke all on function public.data_request_page(uuid, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.data_request_decide(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.data_key_create(uuid, text, text) to service_role;
grant execute on function public.data_api_authorize(text, text, text) to service_role;
grant execute on function public.data_request_page(uuid, uuid, uuid, integer) to service_role;
grant execute on function public.data_request_decide(uuid, text, text, integer) to service_role;

-- Expired records and old usage rows. The API already refuses an expired
-- request; this is what removes the copy.
select cron.schedule('prune-data-portal', '41 4 * * *', $$
  delete from public.data_request_matches m using public.data_requests r
   where r.id = m.request_id and r.expires_at < now();
  delete from public.data_usage where at < now() - interval '90 days';
$$);

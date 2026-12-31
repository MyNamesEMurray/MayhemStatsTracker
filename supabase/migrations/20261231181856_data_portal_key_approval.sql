-- API keys are approved by hand too. Asking for one is a data request of its
-- own kind: just a reason, however short.

alter table public.data_requests
  drop constraint data_requests_kind_check,
  drop constraint data_requests_purpose_check,
  alter column use_type drop not null,
  add constraint data_requests_kind_check check (kind in ('key', 'matches', 'custom')),
  add constraint data_requests_purpose_check
    check (length(purpose) between (case when kind = 'key' then 2 else 20 end) and 2000),
  add constraint data_requests_use_type_required check (kind = 'key' or use_type is not null);

-- Waiting for a key shouldn't stop someone asking for other data as well
drop index public.data_requests_one_pending;
create unique index data_requests_one_pending on public.data_requests (user_id, (kind = 'key'))
  where status = 'pending';

-- Whether a user may use the API at all. An approved key request lasts until
-- it is revoked. Approved match records bring access with them while they
-- last, since the API is how they are read.
create function public.data_has_access(p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.data_requests r
     where r.user_id = p_user and r.status = 'approved'
       and (r.kind = 'key' or (r.kind = 'matches' and r.expires_at > now())));
$$;

-- As before, plus the approval check, so ending someone's access stops the key
-- they already have
create or replace function public.data_api_authorize(p_hash text, p_endpoint text, p_terms text)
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
  if not public.data_has_access(v_user) then
    return jsonb_build_object('error', 'not_approved');
  end if;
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

revoke all on function public.data_has_access(uuid) from public, anon, authenticated;
grant execute on function public.data_has_access(uuid) to service_role;
notify pgrst, 'reload schema';

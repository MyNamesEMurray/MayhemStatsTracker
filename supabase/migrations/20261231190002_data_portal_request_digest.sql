-- One email per person rather than one per request. The first request starts an
-- hour, and everything that person asks for until it is up goes out together.

alter table public.data_requests add column notified_at timestamptz;
-- These were each emailed when they were made
update public.data_requests set notified_at = created_at;

-- Everyone with a new request whose hour is up, and all they have waiting: what
-- they asked for since, and anything from an earlier email that still has no
-- answer. One that was cancelled or answered in the meantime is left out.
create function public.data_digest_due() returns setof public.data_requests
language sql stable set search_path = '' as $$
  select r.* from public.data_requests r
   where r.status = 'pending'
     and exists (
       select 1 from public.data_requests first
        where first.user_id = r.user_id and first.status = 'pending'
          and first.notified_at is null
          and first.created_at <= now() - interval '60 minutes')
   order by r.user_id, r.created_at;
$$;

-- Cron entry point, like invoke_quarantine_digest(): secrets are read when it
-- runs, and the function is only called when there is something to send
create function public.invoke_data_digest() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cron text;
begin
  if not exists (select 1 from public.data_digest_due()) then return; end if;
  select value into v_cron from public.admin_config where key = 'cron_secret';
  if v_cron is null then return; end if;
  perform net.http_post(
    url := 'https://lmzenzxbhotszvwsnhlm.supabase.co/functions/v1/data-portal',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('action', 'send_digests', 'cronSecret', v_cron),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function public.data_digest_due() from public, anon, authenticated;
revoke all on function public.invoke_data_digest() from public, anon, authenticated;
grant execute on function public.data_digest_due() to service_role;

select cron.schedule('data-request-digest', '*/5 * * * *', 'select public.invoke_data_digest()');
notify pgrst, 'reload schema';

-- Approving 5,000 matches copies for about 18 seconds on the live database, and
-- API calls are cut off at 8. PostgREST reads this setting and applies it
-- before the call starts.
alter function public.data_request_decide(uuid, text, text, integer)
  set statement_timeout = '60s';
notify pgrst, 'reload schema';

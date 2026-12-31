-- The form asks people to think twice about a very short reason rather than
-- refusing it, so the length is the maintainer's call and not a rule here
alter table public.data_requests
  drop constraint data_requests_purpose_check,
  add constraint data_requests_purpose_check check (length(purpose) between 2 and 2000);

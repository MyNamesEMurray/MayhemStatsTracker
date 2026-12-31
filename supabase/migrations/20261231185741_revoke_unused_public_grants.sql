-- These four hold contributor tokens, secrets or raw games, and nothing public
-- reads them. Row level security already returned no rows, but the read
-- permission itself was still there from the defaults: one policy added by
-- mistake would have opened them.
revoke all on public.admin_config, public.contributor_stats, public.quarantine,
  public.match_item_events from anon, authenticated;

# Edge functions

The deployed source of the project's Supabase edge functions. Deploy from the
Supabase dashboard (Edge Functions → the function → paste and deploy) or with
the Supabase CLI; the copy here is the record of what is live.

| Function | What it does                                                                                                     |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| `ingest` | Anonymous match upload from the desktop app. Validates, dedupes, rate-shapes, and quarantines implausible games. |

The plausibility ceilings in `ingest` are set from the measured distribution,
not from intuition - see the comment above them. Re-check them if the mode's
augments change what a normal game looks like:

```sql
select round(percentile_cont(0.9999) within group (order by v)::numeric, 1) as p9999,
       round(max(v)::numeric, 1) as max
  from (select p.total_damage_taken::float / m.game_duration as v
          from match_participants p join matches m using (platform, game_id)) x;
```

| `review` | Approve/deny quarantined games in bulk from the review queue page. |
| `quarantine-digest` | Every 6 hours, emails a summary of what's pending with a link to the review queue - only when something new has arrived. |
| `delete-contributions` | Erases one contributor token's games on request. |
| `data-portal` | Accounts, API keys and data requests for mayhemstats.com/data/, and the maintainer's review of them. |
| `data-api` | The public data API. Takes an API key made on the portal. |

## The digest email

`quarantine-digest` sends a count, a breakdown of which plausibility limits
tripped, a warning if any contributor has hit the pending cap, and a button
into the review queue. It carries its own queue link, valid for 7 days, so
there is normally nothing to mint by hand.

It stays quiet unless something new has arrived since the last one: a backlog
does not need an identical reminder every six hours, and the queue page is
where a backlog gets worked.

To see the email without waiting for a real quarantine, POST it with
`preview: true` - it renders and returns the HTML instead of sending, and
marks nothing as notified.

## Minting a review-queue link

If you need a link outside the digest - the emailed one expired, or you want
a longer window - mint one. It authenticates with a key
derived from `review_secret`, bound to an expiry, and carried in the URL
fragment so it never reaches a server log or a `Referer` header.

Run this in the Supabase SQL editor and open the link it returns:

```sql
select 'https://mayhemstats.com/review/queue/#exp=' || e.exp || '&key=' ||
       encode(extensions.digest(c.value || ':admin:' || e.exp, 'sha256'), 'hex')
         as review_link
  from admin_config c,
       lateral (select extract(epoch from now() + interval '24 hours')::bigint as exp) e
 where c.key = 'review_secret';
```

Change the interval for a longer or shorter window. The function refuses a key
minted to live longer than 30 days, and refuses one whose expiry has passed.

Treat the link like a password: anyone holding it can approve or deny
quarantined games until it expires. To revoke every outstanding link at once,
change `review_secret` in `admin_config` - that also invalidates the approve
and deny links in any digest email already sent.

## Setting up the data portal

The portal needs these once, in this order. Until they are done the page's
sign-in fails, so do them before the website deploys with `/data/` in it.

1. Apply the `data_portal` migrations.
2. On GitHub, create an OAuth app (Settings → Developer settings → OAuth Apps).
   Homepage `https://mayhemstats.com`, callback
   `https://lmzenzxbhotszvwsnhlm.supabase.co/auth/v1/callback`.
3. In Supabase, Authentication → Sign In / Providers: turn on GitHub with that
   app's client ID and secret, and turn off Email.
4. Authentication → URL Configuration: add `https://mayhemstats.com/data/` to
   the redirect URLs.
5. Deploy `data-portal` and `data-api` with **Verify JWT off**
   (`--no-verify-jwt`). Each checks its own caller, and an API key is not a JWT.
   `data-api` imports `../data-portal/validate.ts`, so deploy with the CLI or
   include that file.
6. Name the maintainer, using the numeric `id` from
   `https://api.github.com/users/<your username>`:

```sql
insert into admin_config (key, value) values ('data_admin_github_id', '<id>')
on conflict (key) do update set value = excluded.value;
```

New requests are emailed to the maintainer in one message per person, an hour
after their first (`invoke_data_digest()`, checked every 5 minutes), and answers to whoever asked, using
the digest's `resend_api_key`, `notify_email` and `digest_from`. Replies to those
answers go to `data_reply_to`, if it's set. Review requests on `/data/` while
signed in with the maintainer's account.

To lift a block:

```sql
delete from data_blocks where github_id = '<id>';
```

Changing the terms means editing `website/public/data/terms/`, bumping
`TERMS_VERSION` in `data-portal/validate.ts`, and redeploying both functions.
Every key then stops until its owner agrees again.

# Changelog

Written for players, not programmers. The release workflow copies the
matching version's section into the GitHub release notes, and the app shows
it in the update window - so every entry here should be readable at a
glance: what changed, why you'd care. Newest first. Only credit people by
name when a change came from their reported issue or suggestion.

Not every version needs a section. A merge that touches the app cuts a patch
release on its own, and plenty of those change nothing anyone can see - a
refactor, a build fix, a test. Those publish with an empty body, and the
update window skips a release with nothing in it, so the gaps in the numbering
below are deliberate. Write a section when there is something to tell someone,
under the version that merge will ship as: the next patch after the newest tag,
unless `package.json` names a higher one. To ship a minor or a major instead,
set that version in `package.json` and head the section with it.

The update window shows every version between what someone is running and
what they're installing, so a bullet fixing a bug we shipped can reach
people who never ran the broken build. Mark those with the release that
introduced the problem:

    - <!--fixes:v2.10.0--> Fixed the app opening as if it were a fresh install.

Anyone upgrading from before v2.10.0 won't be shown it; anyone who ran
v2.10.0 will. GitHub hides the comment when rendering, and only fixes for
bugs of our own making need it - a fix for a long-standing bug or something
on Riot's end is news to everyone, so leave those unmarked.

## v2.14.25 - 2026-12-31

- On the Community page's weekly chart, patch numbers no longer cover the game count on the tallest bar.
- The Community page's tiles fill the whole row in a narrow window, and "Gameplay analyzed" is now "Time played".

## v2.14.24 - 2026-12-31

- The Matches page no longer keeps rereading your match history in the background while it's open, so it uses far less CPU.
- Match history loads faster when you have thousands of games, most of all when you sort by score, KDA, kills or oldest first.
- Exported backup files are smaller.

## v2.14.23 - 2026-11-30

- The patch comparison page keeps each patch's game count and the "How is this calculated?" link in one piece, so a narrow window no longer splits them mid-phrase.

## v2.14.22 - 2026-11-30

- The Community page's Contributors tile counts every source of games again, as it did before.

## v2.14.21 - 2026-11-30

- Stat tiles keep their numbers on one line, and the 30-day change always sits beneath the number instead of splitting in the middle when a tile is narrow.

## v2.14.20 - 2026-11-30

- The Community page's Games analyzed tile no longer breaks out the imported count. The weekly chart still shows imported games in their own shade.

## v2.14.19 - 2026-11-30

- The Community page now separates games players contributed from games imported into the database. The weekly chart shows the two in different shades, and the contributor numbers count only players who opted in.

## v2.14.18 - 2026-11-22

- Augments the game data lists with a blank name, like the Pentakill augment, now show as "Augment 3176" instead of an empty row.

## v2.14.17 - 2026-11-15

<!-- Written from commit subjects because this version had no section. Rewrite in player language: what changed, and why they would care. -->

- Remove the queue dropdown from the tier lists and champion page
- Freeze the Compare header while the table scrolls sideways in the app
- Freeze board headers when a table scrolls sideways; offer community patches on the local source

## v2.14.16 - 2026-11-15

<!-- Written from commit subjects because this version had no section. Rewrite in player language: what changed, and why they would care. -->

- Port Compare, Community Impact, role filter, auto-widen and tier-list layout to the desktop app

## v2.14.15 - 2026-11-15

<!-- Written from commit subjects because this version had no section. Rewrite in player language: what changed, and why they would care. -->

- feat: add Community site link to title bar
- fix(website): widen queue select, drop redundant title words, scale layout on ultrawide
- feat(website): community stat tiles drop subtitles, show 30 day growth, add four tiles
- feat(website): responsive Change/Chg headers on the compare table
- feat(website): freeze tier list and compare table headers while scrolling
- feat(website): top horizontal scrollbar on tables that scroll sideways
- feat(website): compare table scrolls with the page like the tier lists
- fix(website): table header corners match the panel; small phone overflow on compare and community
- fix(website): mobile control layout and nav, opaque site header, no gap under it
- feat(website): themed checkbox style
- feat(website): pin champions and augments to the top of the compare table, with a link from champion pages
- feat(website): fit long augment names in fixed rows, one row height for all tables, square champion icons, compare notes moved to About
- feat(website): names shrink only when they do not fit, compare ranks count pinned rows, mobile pin and nav polish
- feat(website): sample size under each compare win rate, asterisk under 20, right-aligned figures
- fix: audit round 1 - saved community summary, shared item rule and key, tested compare and auto-widen logic, strict prerender on deploy, URL and perf cleanups
- Fix CI: restore Poro-Snax exports, format, type fix, prerender retry

## v2.14.14 - 2026-09-24

<!-- Written from commit subjects because this version had no section. Rewrite in player language: what changed, and why they would care. -->

- Filter augment_stats and item_stats reads by patch and cache them per patch

## v2.14.13 - 2026-09-20

- <!--fixes:v2.14.12--> **Updating from inside the app works again.** The repository was renamed, and the app checked the download link against the old name before installing anything. Every update was refused with "Unexpected download URL". The check now asks who published the file rather than what the repository is called, so a rename cannot break it again. If you were stuck, you can update from here as normal.

## v2.14.12 - 2026-09-20

- <!--fixes:v2.14.8--> **Links in these notes read as links now.** A line mentioning the website came through as `[MayhemStats.com](https://mayhemstats.com/)`, brackets, URL and all, in the middle of a sentence. This window draws text rather than rendering markdown, and it only knew how to handle bold. Links are now shown by name and open in your browser when clicked, and backticks no longer show up around things like `<!--`.

## v2.14.11 - 2026-09-20

- <!--fixes:v2.14.8--> **The update window no longer shows you a note meant for whoever writes these.** Some release notes arrived with a line of editing instructions above them, starting `<!--`. It was supposed to be invisible, and it is on the release page, but this window draws the text as it comes. It is filtered out now.

## v2.14.9 - 2026-09-20

- **Champion names no longer overlap the tier badge on the tier list.** At certain window widths the name column was squeezed so far that every name on the board drew straight over the badge beside it, and the header read "CHAMPITIER". It only happened in a narrow band of widths, but that band covers a lot of laptops. [MayhemStats.com](https://mayhemstats.com/) had it too.

## v2.14.8 - 2026-09-20

- **Groundwork for signed downloads.** Windows SmartScreen warns about the installer on first run because the executables are not code signed. The release build now submits them to the [SignPath Foundation](https://signpath.org/) to be signed, and the download page and README carry the signing policy SignPath asks for. The certificate is still being issued, so releases until then are unsigned and the warning stays; nothing you need to do either way.

## v2.14.7 - 2026-08-28

- <!--fixes:v2.14.6--> **The in-game build no longer mixes in Mayhem Classic items.** ARAM Mayhem and Mayhem Classic use almost entirely separate items - Classic has its own copy of nearly every one - and the In game panel was reading both at once, so a Classic Rabadon's could sit in a Mayhem build next to the real one. It now reads the queue you are actually in, asking the client which one that is rather than following whatever the Champions tab was last set to, and it says which queue it is showing. If you play Mayhem Classic you get Mayhem Classic builds and augments.
- **The in-game build reaches back when the patch is thin.** The augment board already widened to the last few patches when the newest one had too little on your champion to rank; the build now counts too. A patch that has enough augments but not enough games to fill six item slots widens, and both halves always show the same patch range.

## v2.14.6 - 2026-08-28

- **The In game tab now says what to buy, too.** Under the augment board there's a core build for the champion you're playing: the six items the community wins most with, ranked the same way the champion page ranks them. What makes it worth reading mid-game rather than beforehand is that it reads your inventory - items you've already bought move out of the recommendation and sit to one side as bought, so what's left on the list is what you can still buy. Sell something and it comes back. Components you're holding mid-combine don't count as the item they build into.

## v2.14.5 - 2026-08-28

- **See what to take while you're picking augments.** An **In game** tab appears while a game is running and ranks the augments the community wins with on the champion you're playing, split by rarity. Ones you've already taken drop off the list, so what's left is what you can still be offered. It opens itself when a game starts, unless you'd deliberately gone somewhere else in the app. What it can't do: the game doesn't tell the app which three augments it's offering you - nothing Riot publishes exposes that - so this is a board to glance at and match your offer against, not something that picks for you.
- **Champion pages show who beats whom.** Every shared game has always recorded which champions faced each other across the two teams, and nothing ever read it. There's a **Matchups** panel now: who this champion is strong into, who it struggles against, and how many games each is drawn from. Click an opponent to open theirs. [MayhemStats.com](https://mayhemstats.com/) has the same panel on its champion pages.
- **Augments that work together.** Expand an augment on the Augments tab and, next to the champions it's best on, you'll see what it pairs well with - and how far the pair beats the better of the two on its own, which is the part that isn't just "this augment is good on its own". Nobody else records Mayhem augments at the grain this needs, so it isn't a number you can go and check somewhere else. [MayhemStats.com](https://mayhemstats.com/) shows it too.
- **Your record, next to everyone's.** A champion page reading community stats now puts your games on that champion under the community's - 41 games at 43.9% against 5,612 at 53.0% - and tells you how many of the games behind that community number are yours. Under twenty games of your own it says so rather than showing a difference, because a gap that thin is noise.
- **The app works in half a window.** Drag it narrow and the tier lists fold into cards instead of squeezing the table, with a sort control where the clickable headers were. The window wouldn't go below 900px wide, which is more than half of most laptop screens; it goes to 720 now.
- **The patch range you pick stays picked.** Opening a champion and coming back put the list back on the current patch, so a range had to be chosen again every single time. It's kept until you change it - through champion pages, and across the Champions and Augments tabs.
- **The first launch draws sooner.** Opening the app for the first time downloaded every patch the community has ever recorded before the Champions tab could show anything. It fetches the newest few now and fills in the rest behind you.

## v2.14.4 - 2026-08-28

- **Augment wording no longer waits for an update.** Hover descriptions used to be built into the app, so an augment reworded in a patch kept its old wording until a new version shipped and you downloaded it. They are fetched now, like champion names and item data always have been, so the next time you open the app the text is current. This is the last release the descriptions themselves will need.
- **Augment names survive going offline.** Open the app with no connection and augments used to show as "Augment 2141", because the list they come from is fetched fresh each launch and there was nothing to fall back on. It is kept on disk now, so anything you have loaded once stays readable, descriptions included.

## v2.14.3 - 2026-08-28

- **Hover text for patch 16.17's augments.** Ultra Hydra and Upgrade Death's Dance describe themselves now instead of hovering with just a name - they were added this patch, and the wording is generated from the game's own text, so it arrives a release behind the augment itself. Two more were reworded on Riot's end: Upgrade Infinity Edge no longer claims to grant Critical Strike Chance, because it no longer does, and Upgrade Ravenous Hydra now says it raises the item's own life steal rather than granting you some.

## v2.14.2 - 2026-08-28

- **Look at more than one patch at a time.** The patch dropdown could show you a single patch or all of them, with nothing in between - so "how has this champion done since the rework two patches ago" was a question you couldn't ask here. Pick **Patch range…** and you get a start and an end. It's on the champions list, the augments list, champion pages and your match history, and it's the same control [MayhemStats.com](https://mayhemstats.com/) has had for a while, so a range you link from one opens the same way in the other.
- **Champion pages already reached back; now they reach back from wherever you are.** When a champion has too few games on the patch you're looking at, the page quietly widens until there's enough to say something. It used to start from a single patch. Given a range, it now widens outward from the oldest patch you asked for instead of starting over.

## v2.14.1 - 2026-08-25

- **A losing win rate now looks like one.** The bar beside a win rate filled green whether the number read 62% or 38%, so a champion you lose on looked at a glance like one you win on - the only thing telling them apart was how far along the green went. Losing rates now fill red, matching the percentage sitting right next to it, which was already coloured that way. [MayhemStats.com](https://mayhemstats.com/) has always drawn those rows red; the app was the odd one out.
- **Item icons match the website's.** Items in a build path now carry the same thin outline they have on the site, so a dark item square stops bleeding into the background behind it. Augment icons got the same treatment - the rim marking a silver or a gold augment is a shade stronger than it was, which is what the site has always used.

## v2.14.0 - 2026-08-25

- **Hover an augment to see what it does.** Point at any augment icon - in match history, in a match's scoreboard, on a champion's page, on the Augments tab - and you get its name, its rarity and a one-line description of the augment. Hovering used to give you the name and nothing more, which is no help at all when you're looking at four icons you've never picked. [MayhemStats.com](https://mayhemstats.com/) does the same now, on the augment tier list and on champion pages, where hovering an augment gave you nothing at all.
- **Some numbers read as "?".** The augment list Riot publishes has names, icons and rarities but no description text anywhere in it, so the wording comes from the game's own text, which fills in each exact number from the game you're playing. With no game running there's nothing to fill in, so a "?" stands where the number goes - "Gain ?% Attack Damage". Two of the mode's augments have no description text at all and hover with just their name.

## v2.13.0 - 2026-08-24

- **Your contributor ID is yours to keep.** Settings → Community stats now shows it, masked, with a copy button. It's the only handle you have on the games you've shared: enter it on a new machine and your contributions come with you. Without it, a fresh install counted as a new contributor and the old games could never be withdrawn - including if your PC died.
- **Treated like a password.** The ID stays masked until you click it, re-hides itself after 30 seconds, and copies without ever appearing on screen - so it can't end up on a stream by accident.
- **Generate a new ID if yours gets out.** Anyone holding your ID can withdraw your games or contribute under them, so there's now a way to revoke one. It withdraws everything the old ID contributed, issues a new one, and re-uploads your games under it. If the withdrawal fails nothing changes, because a new ID issued first would strand the old contributions permanently.

## v2.12.10 - 2026-08-24

- <!--fixes:v2.12.9--> **The Augments tab was counting slots, not games.** Its header read "449,551 games" on a patch the Champions tab called 46,408 - it was dividing total augment picks by four, which counts player slots rather than games, and undercounted even those because a player who took three augments contributes three picks. Both tabs now read the same number from the same place. Augment pick rates shift by a tenth or two as a result, and now match the website exactly.

## v2.12.9 - 2026-08-24

- **The title bar matches the website's logo.** MAYHEM in beige, STATS in gold - the split the site uses - and TRACKER in gold and heavier, which is what marks this as the app rather than the site.
- **Bold text is finally bold.** The bundled font carries weights from 100 to 900, but was declared as 400–700, so every "extra bold" heading in the app and on the website quietly rendered one step lighter than intended. Headings now land where they were meant to - about 1% wider, nothing moves.
- **The Augments tab has the columns the website has.** Tier, Score, Win Rate, Picks, Pick Rate, KDA and Damage, in that order, on both sources. Tiers rank each augment against its own rarity, the same way the site does it - a Prismatic and a Silver are never ranked against each other.
- **Both tier lists say what they're showing.** The heading now reads "ARAM Mayhem Champions Tier List" and follows the queue you've picked, with the patch and game count underneath. The count was always the games in that patch and queue; the old heading just didn't say so, which made it look like the whole database had shrunk.
- **Numbers carry a thousands separator everywhere.** The website was showing damage as "50.6k" and game counts as "4139" while the app showed "50,580" and "4,139". Both now read 50,580 and 4,139.
- **Removed the "20+ games" toggle.** With tens of thousands of games in a patch nearly everything clears that bar, and a thin row is already marked with a `*`. Champion pages still hold their build lists to the same floor, where a handful of picks genuinely can mislead.

## v2.12.8 - 2026-08-24

- <!--fixes:v2.12.7--> **Fixed the Augments tab sitting on "Loading..." forever.** Upgrading to v2.12.7 left a community cache from the previous version on disk, written before the augment rollup existed. Anything inside its six-hour window was read back as if it had one, and the augment list waited on a request that had already failed. The cache now records which version wrote it and is refetched when that doesn't match, so this can't recur the next time the shape changes. A failed load also says what went wrong and offers a retry, instead of showing "Loading..." indefinitely.
- **Dropped the Multikills column from Champions.** Across 137,000 games a per-champion multikill total says more about how often a champion is picked than how it plays, and it was clipping the edge of the window. The remaining columns get the space back.

## v2.12.7 - 2026-08-24

- **The Augments tab can show the community's games.** The source switch that Champions has now sits on Augments too, so you can flip between your own augment picks and everyone's without leaving the tab. Expanding an augment loads which champions carry it across the whole pool. The tab now mirrors the website: one ranked list, no separate views.
- **The source switch is app-wide.** Turn on Community on Champions and the Augments tab is already showing community numbers when you get there, and the other way round. It sticks between launches, and a champion page opened without an explicit link follows it too.
- **"My games" is now "My performance"**, which is what it actually means - how these have gone for _you_, not a different set of games.
- **Community stats stay give-to-get.** The Community switch on Champions and Augments is only usable while you're sharing your games. Off, it sits there greyed out and tells you where to turn it on - or where to read the same numbers on the website without doing so. Turning it on in Settings unlocks it straight away, no restart.
- **Removed: My Lobbies, and the augment pick-slot and best-pairs views.** My Lobbies showed everyone in your own games, which was worth having before there was a community pool and is thin next to 137,000 games now. The two augment views went the same way - the app's Augments tab is the website's, plus the community switch. If you miss any of them, say so and they can come back.

## v2.12.6 - 2026-08-24

- **Every column sorts.** Click any header on Champions, Augments, Friends or a champion's item and augment tables and the table sorts by it - click again to reverse. Champion and augment names sort A→Z, numbers sort biggest-first, and the columns that never responded to a click before - Tier, Pick Rate, Player, Champion, the per-slot augment win rates, the augment pairs - now do. Headers are keyboard-reachable and announce their sort state to a screen reader.

## v2.12.5 - 2026-08-24

- **One Score, everywhere.** Champions were ranked one way and items and augments another, both called "Score" - two numbers wearing one name. Everything now uses the confidence score: the win rate the games behind an entry will support, out of 100. Champion tiers shift a little as a result, and the shift is the point - on a fresh patch a champion with fifteen games no longer sits above one with two hundred. Over a full patch range almost nothing moves, because there the evidence is in.

- The community stats load again, and load fast. With 136,000 games in the database the app was downloading every augment and item row in existence - more than half a million of them - before it could draw a champion page, and the server started refusing the request outright. It now pulls the champion table up front and fetches a champion's augments and items when you open that champion, keeping the last two dozen you looked at in memory so flipping between them is instant. <!--fixes:v2.12.0-->
- <!--fixes:v2.12.2--> **Items and augments are ranked by the record behind them, not just the record.** A 5-game item at 100% was landing above Warmog's Armor at 60.1% over 2,635 games - the old ranking all but tied them, which is the wrong answer at 500 times the evidence. Every list now shows a **Score out of 100**: the win rate the games actually support, so a perfect handful of games starts low and climbs as it proves itself, instead of arriving at the top and sliding down. The five-game item scores 56.6; Warmog's scores 58.2.
- **Components are out of the build lists.** Ruby Crystal, Giant's Belt and Recurve Bow were showing up with win rates earned by sitting in someone's inventory at the final whistle, not by being anyone's plan. Items that only _look_ like components stay: Manamune and Archangel's Staff transform rather than build into anything, so they read as the finished items they are. A **Components** button in the list header brings the parts back if you want them.
- Tier-2 boots are back in the build lists and build paths. Ionian Boots of Lucidity, Berserker's Greaves and four others were being treated as parts because they cost under 1000g - a boot counts because it's built from the boots everyone starts with, not because of its price.
- Long item names are no longer cut off on a phone. "Overlord'..." now reads as Overlord's Bloodmail: the number columns give up some width, the win-rate meter steps aside for its percentage, and a name that needs two lines gets them.

## v2.12.4 - 2026-08-23

- Win rates line up in a column again. The `*` marking a small sample sat inside the number, so a starred row pushed its percentage a character to the left and the column zig-zagged; the asterisk now keeps its own space whether or not it's shown, and the digits are set in tabular figures so they stay in step too. Fixed on the champion table, the champion page's augment lists, and the augment slot table.

## v2.12.3 - 2026-08-23

- The item and augment lists on a champion page no longer show entries with fewer than five picks. Ranking blends the win rate with how much data stands behind it, but at two or three picks a perfect record could still edge out a solid one over thirty games - so the rows too thin to rank are simply left out rather than competing. The lists say so underneath.

## v2.12.2 - 2026-08-23

- <!--fixes:v2.7.0--> **Item and augment lists were ranked by how often something was built, not by how well it did.** The most *popular* entry sat at the top of a list that reads as "what works" - two different questions, and the pick count in each row already answered the first. Both lists now rank by the same shrunk win rate everything else uses, on the site as well as in the app.
- The champion page's item and augment lists gained what the website has: **item names**, a **search box** for each list, a **rarity filter** for augments, and a control to rank by score, win rate, or games.
- A champion page with too little data on the current patch now **reaches back a patch at a time** until there's enough to say something, exactly as [mayhemstats.com](https://mayhemstats.com/) does - with a note saying which patches it used, and a one-click way back to the single patch.
- The Champions tab opens faster. Community stats download in parallel instead of one page at a time, carry only the columns the app reads, start loading when the app does, and an out-of-date cache is shown immediately while a fresh copy arrives behind it.

## v2.12.1 - 2026-08-23

- Clicking a champion now opens a **full champion page** rather than a strip inside the table row: tier, score, win rate, the core build, and the best augments for each rarity, laid out the way the champion pages on [mayhemstats.com](https://mayhemstats.com/) are. It follows whichever source you're on - your own games, or the community's.
- The champion table gained **Tier**, **Score** and **Pick rate** columns and sorts by score by default, using the same ranking the website uses. A champion should read the same in both places, and now does.
- <!--fixes:v2.12.0--> Community kills, deaths and assists are rounded to one decimal again, and damage and gold to whole numbers. They were arriving as raw averages - 10.633333333333333 kills - in the table.
- <!--fixes:v2.12.0--> Fixed the patch filter clearing itself while you browse community stats for a patch you haven't played yourself.

## v2.12.0 - 2026-08-23

- The **Champions** tab can now show everyone's games, not just yours. A **My games / Community** switch sits above the table: flip it and the champions, augments, and items all come from the shared database behind [mayhemstats.com](https://mayhemstats.com/), so looking up a build no longer means leaving the app. Expand a champion and you get its best augments and items across every contributed game.
- Those community numbers are stored on your machine and refresh a few times a day, with a **refresh** link when you want them sooner. If you're offline they keep showing whatever they last had rather than going blank.
- **"Global" is now "My Lobbies"** - which is all it ever was: everyone who turned up in _your_ matches. The old name sounded like it meant everyone's games, so an empty champion row read as "nobody plays this" when it really meant "you haven't played with one".
- The app now ships with its own font instead of borrowing whichever one your operating system hands it, so it looks the same everywhere - and matches the website.

## v2.11.3 - 2026-08-22

- Poro-Snax no longer counts as a purchased item in the community build paths on [mayhemstats.com](https://mayhemstats.com/). It's handed out for free, so it was showing up as the first "buy" for every champion and pushing a real item out of the row. The app already hid it from your own match build orders; now it stops being sent up with them too.

## v2.11.2 - 2026-08-16

- "Last game Xm ago" now counts from when the game **ended** rather than when it started. A 28-minute game that began 34 minutes ago was being reported as 34 minutes ago when you'd actually finished playing 6 minutes earlier.

## v2.11.1 - 2026-08-16

- Match rows now show **when a game was played** - the date and clock time - instead of "3d ago". The old text was also being cut off mid-sentence on the Overview page, so the part that got hidden was exactly the part that told you when.
- "Last game Xm ago" and the friends list still count in relative time, where that's the useful reading.

## v2.11.0 - 2026-08-16

- The update window now shows **everything** you're about to install, not just the newest version's notes. Skipping three releases used to mean seeing one of them; now each version gets its own heading.
- Notes about bugs from a version you never ran are left out, so you aren't warned about problems that never reached you.

## v2.10.2 – v2.10.3 - 2026-08-16

- Fixed **Backfill history** failing with a "403" error and staying broken. The app remembers which of Riot's regional match-history servers answers for your account; if that changes, or your client's sign-in expires, it now re-checks and retries instead of failing every time from then on. If Riot still refuses, the message now says which of its servers refused, whether your client's sign-in belongs to the account being looked up, and Riot's own reason - so a report is enough to diagnose it.

## v2.10.1 - 2026-08-16

- <!--fixes:v2.10.0--> **Fixes v2.10.0 opening as if it were a fresh install.** The rename moved where the app looked for your data, so it found nothing and started over. Your match history was never deleted - it was sitting in the old folder the whole time, and this release moves it into place on first launch. Nothing to do but update.
- <!--fixes:v2.10.0--> If you ran v2.10.0 and recorded games in it, those stay behind in a leftover `Mayhem Tracker` folder in AppData; your original history takes priority. That folder is safe to delete once you've confirmed your games are back.

## v2.10.0 - 2026-08-16

- The app is now called **MayhemStats Tracker**, matching the site it powers. Nothing else changes: your match history, settings, and community contributions all carry over untouched.
- mayhemstats.com now has a proper [download page](https://mayhemstats.com/download/) - both builds, what to do about the Windows SmartScreen warning, and straight answers on what the app does and doesn't send.

## v2.9.3 - 2026-08-16

- Match rows now breathe with the window: the spacing between item and augment icons, and between the row's sections, grows smoothly as you widen the app instead of staying pinned at its smallest size.

## v2.9.2 - 2026-08-16

- Champions, Augments and Global tables now use a maximized window too: win-rate meters grow with the space and champion icons scale up, instead of leaving wide empty columns.
- Fixed a faint vertical seam that could show across match rows on large displays.

## v2.9.1 - 2026-08-16

- Match rows now rearrange for wide windows instead of leaving a big empty stripe: bigger champion, item and augment icons, items and augments laid out in a single row, longer damage bars, and gold earned added to the row.

## v2.9.0 - 2026-08-16

- Maximizing the window now actually uses the space: every stats page fills the width, and match rows stretch their damage bars instead of leaving a gap.
- Filter dropdowns keep a fixed width, so choosing a champion or patch no longer nudges the controls beside them.
- The scrollbar no longer shifts the page sideways when it appears or disappears - in the app and on mayhemstats.com.
- Developer tools are hidden by default now. Press Ctrl+Shift+D to show them in Settings (and again, or the Hide button, to put them away).

## v2.8.5 - 2026-08-16

- Finished games now appear almost immediately. The app reads your match straight from the end-of-game screen instead of waiting for Riot's match history to catch up, which was taking several minutes.

## v2.8.4 - 2026-08-16

- The app now keeps watching for a finished match for a couple of minutes after the game ends, instead of giving up after 40 seconds - Riot's client sometimes takes that long to publish it.
- New **Sync diagnostics** readout (Settings → Developer) showing what was recorded, when the app last checked, and what it told the window - with a copy button, for reporting problems.

## v2.8.3 - 2026-08-16

- Fixed the game list not showing matches that were already recorded in the background - Refresh now always re-reads your stored games, and the app catches up on its own whenever you bring the window back to the front.

## v2.8.2 - 2026-08-15

- The "Last game Xm ago" label on the Overview page now counts up on its own while the app is open, instead of freezing at whatever it said when the page loaded.

## v2.8.1 - 2026-08-15

- Fixed new games not appearing until you clicked Refresh. Finished matches now show up on their own again, and history imports that run in the background report themselves too.
- Games also land faster: instead of waiting for the next check, the app grabs a match within seconds of the end-of-game screen.

## v2.8.0 - 2026-08-15

- New **Start with Windows** option (Settings → General). Mayhem Tracker signs in with you and waits in the tray, so games are recorded and synced without opening it first - no window pops up at login.

## v2.7.0 - 2026-08-14

- Build orders now feed the community stats: if you share match data, the item purchase timings your app records (for all ten players in your games) upload with them - still fully anonymous.
- mayhemstats.com champion pages gained a **Typical build path** section showing the order items are actually bought and when, built from live-tracked games. It appears per champion once enough tracked games exist.

## v2.6.0 - 2026-08-14

- **Build orders**: while you play, the app now records the order every player buys their items in - open any tracked match's details to see each player's item timeline with minute stamps. Works automatically for games played with the app running (window or tray); can be turned off in Settings → General.
- Augments that grant an active ability show up in the build order too, with when they were picked. (Riot's live data doesn't expose the augment choices you're offered, so offered-vs-taken stats aren't possible - we checked.)

## v2.5.2 - 2026-08-14

- The update window now shows what's new right inside the app, before you click update.
- Release notes on GitHub are now written for humans - this changelog is the source.

## v2.5.1 - 2026-08-14

- Fixed updating the installed version hanging with a blank command window. Updates now install silently in the background and relaunch the app when done.
- New **Check for updates** button in Settings → General, and the app now re-checks on its own every few hours instead of only at launch.

## v2.5.0 - 2026-08-14

- New Developer option (Settings → Developer) to record live game data to local files during matches - groundwork for upcoming item purchase-order and augment timing stats. Off by default, and recordings never leave your PC.

## v2.4.1 - 2026-08-13

- In-app updates now work for the installed version too, not just the portable exe.

## v2.4.0 - 2026-08-13

- The Global tab now unlocks by contributing your games to the community pool. Until then it shows live community totals and a one-click way to opt in.
- Fixed item icons sometimes staying broken in match history rows until you switched tabs.

## v2.3.2 - 2026-08-13

- Patch numbers now match Riot's naming everywhere - patch 26.16 instead of the internal 16.16. Your database converts itself on first launch.

## v2.3.1 - 2026-08-12

- The portable download is now clearly named `MayhemTracker-Portable.exe`.
- Fixed the updater accidentally downloading the installer instead of the portable exe.

## v2.3.0 - 2026-08-12

- Augments page: new **By pick slot** and **Best pairs** views.
- The database is now about 3× smaller, and the app frees its memory while minimized to the tray.
- New installer download (`MayhemTracker-Setup.exe`) alongside the portable exe.
- Every stats page now opens on the current patch and ARAM Mayhem queue, matching mayhemstats.com.
- Imported backup files can no longer be re-uploaded to community stats, keeping the shared data trustworthy.
- The app finally shows its real name and icon in Task Manager.

## v2.2.0 - 2026-08-11

- New first-run tour covering what the app does and how community sharing works.
- Full visual redesign matching mayhemstats.com, including the new crossed-swords look.

## v2.0.0 – v2.1.0 - 2026-08-09

- Community stats: opt-in anonymous sharing powering mayhemstats.com - tier lists, augment win rates, and builds from real Mayhem games.
- Site and app rebranded as MayhemStats with a unified design.

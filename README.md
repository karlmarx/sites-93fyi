# sites-93fyi

One repo for small static sites on 93.fyi subdomains. Each folder in `sites/` becomes `<folder>.93.fyi`, served by its own assets-only Cloudflare Worker. The Worker's custom domain makes Cloudflare create the DNS record, so no DNS edits are needed.

## Add a site
1. `scripts/new-site.sh <name>` (creates `sites/<name>/` from `_template/`).
2. Put the static files in `sites/<name>/public/` (index.html at minimum).
3. Commit and push to `main`. The Action deploys only the sites that changed.

Redeploy one site by hand: Actions > "Deploy changed sites" > Run workflow, enter the folder name.

## One-time setup
Repo secret `CLOUDFLARE_API_TOKEN`: a scoped API token (not the Global API Key) from the Edit Cloudflare Workers template with the 93.fyi zone, plus Account > Access: Apps and Policies > Edit.

## Sites
- `seaworld` -> seaworld.93.fyi: editable Thanksgiving park day plan (Nov 26, 2026).
- `weekend` -> weekend.93.fyi: editable Orlando weekend plan (Nov 27 to 29, 2026).
- `uphoto` -> uphoto.93.fyi: Universal ride photo compendium (IOA and USF on-ride cameras, poses, checklists).
- `mummy` -> mummy.93.fyi: Every Seat, an in-browser ride photo stacker (Revenge of the Mummy, Forbidden Journey): put people from several ride photos into every seat, or clone one person across the row. No photos are stored in the repo or on the site.
- `ontoobig` -> ontoobig.93.fyi: On items returned before (with sizes and reasons) and items kept, to check before buying again.
- `returns` -> returns.93.fyi: PRIVATE purchase and return tracker (send back soon, sizes, Amex Return Protection backup dates). Owner-only Access login. A Worker serves `/api/*` from a D1 database; no purchase data is in this repo.
- `plexhowto` -> plexhowto.93.fyi: step-by-step guide for a guest to play a title from the Plex server on the Apple TV (one question per screen, common fixes).
- `id4` -> id4.93.fyi: VW ID.4 tips and tricks for friends (warnings, charging resets, recalls, Tesla Supercharger adapter).
- `film` -> film.93.fyi: pickleball Film Room. Clips play with timed coaching notes, slow-mo loops, side-by-side compare, and themes tracked across sessions. See `sites/film/README.md`.
- `roger` -> roger.93.fyi: Roger's serve legality review (Section 7 checks, clip by clip, review video, filming tips). See `sites/roger/README.md`.
- `rogerserve` -> rogerserve.93.fyi: Roger's serves frame by frame (slow GIF loops, wrist and paddle head marked at contact, plain verdicts). Built by a repeatable pipeline in `sites/rogerserve/tools/`. See `sites/rogerserve/README.md`.
- `ballsdeep` -> ballsdeep.men (its own domain, not a 93.fyi subdomain): Balls Deep pickleball team site, roster and record. See `sites/ballsdeep/README.md`.
- `thirsttrip` -> thirsttrip.93.fyi: Thirst Trip, a cheeky 18+ menu of ideas for Berlin, Amsterdam and Cologne in April and May 2027 (big dates, ideas by city and mood, events, tops vs bottoms, getting around). Words only, no photos. Facts live in `sites/thirsttrip/public/data.js` with a source link each.
- `contagious` -> contagious.93.fyi: one-page, sourced look at how likely a chest cold is still contagious over a planned weekend (day by day, what moves the risk, options). Dated Dec 31, 2026.

## Sites are public by default
Your Cloudflare Zero Trust has a wildcard Access app ("93.fyi Subdomains") that puts a login in front of every *.93.fyi subdomain. After each deploy, `scripts/ensure-public.sh` creates a separate Access app for the site's exact hostname with a **Bypass / Everyone** policy, so that site opens with no login. The more specific hostname wins over the wildcard, and the wildcard app and other hostnames are never touched. If the hostname already has its own Access app, it is left alone.

To keep a site behind the login, add an empty `sites/<name>/.private` file before its first deploy.

To lock a site to named people only, add `sites/<name>/.access-allow` (one email per line). The deploy then runs `scripts/ensure-private.sh`, which creates an Access app for the exact hostname with an Allow policy for just those emails (and refuses to run if a Bypass app already exists for it).

The token needs one extra permission for this: Account > **Access: Apps and Policies** > **Edit**.

# ballsdeep.men

Team site for Balls Deep, PrideSports Fort Lauderdale Winter 2027 pickleball league. Static files in `public/`, served by the assets-only Worker `ballsdeep-men` on the apex domain ballsdeep.men (registered at Cloudflare Registrar in the same account, so the custom domain creates its own DNS record).

## Edit the site
- **Roster:** `public/roster.js`. Names in `ROSTER`; `{ open: true }` is a recruiting card. Replace one with a name when someone joins.
- **Recruiting contact:** `public/roster.js`, `JOIN.joinUrl`. While it's empty, the buttons say the join link is coming soon.
- **Record:** `public/season.js`. Add one line per game to `GAMES`. The page works out W-L-T, the dive log and the next game.
- **Logo:** drop a square PNG at `public/logo.png` (1024 x 1024, transparent background, under 300 KB). Until then a placeholder badge shows. It's also the link preview image.

## Deploy
Not live yet. The repo's GitHub Action token is scoped to the 93.fyi zone, so it can't attach ballsdeep.men (and Actions minutes are out until Jan 1). Deploy with Cloudflare Workers Builds instead, for free:
Workers & Pages > Create > Import a repository > `karlmarx/sites-93fyi`, project name `ballsdeep-men`, root directory `sites/ballsdeep`, deploy command `npx wrangler deploy`, build watch path `sites/ballsdeep/*`.

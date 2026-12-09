# ballsdeep.men

Team site for Balls Deep, PrideSports Fort Lauderdale Winter 2027 pickleball league. Static files in `public/`, served by the assets-only Worker `ballsdeep-men` on the apex domain ballsdeep.men (registered at Cloudflare Registrar in the same account, so the custom domain creates its own DNS record).

## Edit the site
- **Roster:** `public/roster.js`. Names in `ROSTER`; `{ open: true }` is a recruiting card. Replace one with a name when someone joins.
- **Recruiting contact:** `public/roster.js`, `JOIN.joinUrl`. While it's empty, the buttons say the join link is coming soon.
- **Record:** `public/season.js`. Add one line per game to `GAMES`. The page works out W-L-T, the dive log and the next game.
- **Logo:** two files in `public/`:
  - `logo-anim.gif`: the animated logo. Plays normally. Keep it small (aim for under 1.5 MB, about 640 px wide).
  - `logo.png`: a still of its last frame, same size. Shows when the visitor has reduced motion turned on, if the animation fails to load, and as the link preview image.
  - Until they're added, a placeholder badge shows.
  - Later, to use WebM/MP4 instead of the GIF: swap the `<picture>` in `index.html` for `<video autoplay muted loop playsinline poster="logo.png">` and hide it under `prefers-reduced-motion: reduce`, showing `logo.png` there instead.

## Deploy
Not live yet. The repo's GitHub Action token is scoped to the 93.fyi zone, so it can't attach ballsdeep.men (and Actions minutes are out until Jan 1). Deploy with Cloudflare Workers Builds instead, for free:
Workers & Pages > Create > Import a repository > `karlmarx/sites-93fyi`, project name `ballsdeep-men`, root directory `sites/ballsdeep`, deploy command `npx wrangler deploy`, build watch path `sites/ballsdeep/*`.

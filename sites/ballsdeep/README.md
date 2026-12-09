# ballsdeep.men

Team site for Balls Deep, PrideSports Fort Lauderdale Winter 2027 pickleball league. Static files in `public/`, served by the assets-only Worker `ballsdeep-men` on the apex domain ballsdeep.men (registered at Cloudflare Registrar in the same account, so the custom domain creates its own DNS record).

## Edit the site
- **Roster:** `public/roster.js`. Names in `ROSTER`; `{ open: true }` is a recruiting card. Replace one with a name when someone joins.
- **Contact us button:** `public/roster.js`, `CONTACT`. Opens an email to team@ballsdeep.men with the subject "I want to play for Balls Deep"; the address also shows as text. The open roster cards use the same link. The address needs Cloudflare Email Routing on ballsdeep.men to forward somewhere.
- **Record:** `public/season.js`. Add one line per game to `GAMES`. The page works out W-L-T, the results list and the next game.
- **Logo:** two files in `public/`:
  - `logo-anim.gif`: the animated logo (now: the "we keep 'em deep" placeholder, 560 x 315, 16:9). Plays normally. Keep it under about 1.5 MB.
  - `logo.png`: a still of its last frame, same size. Shows when the visitor has reduced motion turned on, if the animation fails to load, and as the link preview image.
  - If both are missing, a built-in badge shows.
  - To shrink a new GIF: `gifsicle -O3 --lossy=50 in.gif -o logo-anim.gif` (scale to 560 px wide first if it's still too big).
  - Later, to use WebM/MP4 instead of the GIF: swap the `<picture>` in `index.html` for `<video autoplay muted loop playsinline poster="logo.png">` and hide it under `prefers-reduced-motion: reduce`, showing `logo.png` there instead.

## Deploy
Not live yet. The repo's GitHub Action token is scoped to the 93.fyi zone, so it can't attach ballsdeep.men (and Actions minutes are out until Jan 1). Deploy with Cloudflare Workers Builds instead, for free:
Workers & Pages > Create > Import a repository > `karlmarx/sites-93fyi`, project name `ballsdeep-men`, root directory `sites/ballsdeep`, deploy command `npx wrangler deploy`, build watch path `sites/ballsdeep/*`.

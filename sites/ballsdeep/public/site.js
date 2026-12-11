// Renders the page from roster.js (ROSTER, CONTACT) and season.js (SEASON, GAMES).
// You shouldn't need to edit this file to update the team or the record.

const $ = sel => document.querySelector(sel);

// ---- season -------------------------------------------------------------
const played = g => g.us != null && g.them != null;
const result = g => (g.us > g.them ? 'W' : g.us < g.them ? 'L' : 'T');
const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay = s => parseDay(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const when = g => [fmtDay(g.date), g.time, g.court ? `Court ${g.court}` : ''].filter(Boolean).join(' · ');

const games = (typeof GAMES !== 'undefined' ? GAMES : []).slice().sort((a, b) => a.date.localeCompare(b.date));
const record = games.filter(g => !g.playoff && played(g)).reduce((r, g) => {
  r[result(g).toLowerCase()]++;
  return r;
}, { w: 0, l: 0, t: 0 });

$('[data-w]').textContent = record.w;
$('[data-l]').textContent = record.l;
$('[data-t]').textContent = record.t;

const today = new Date(); today.setHours(0, 0, 0, 0);
const next = games.find(g => !played(g) && parseDay(g.date) >= today);
if (next) {
  $('[data-next]').textContent = `${when(next)} · vs ${next.opp}`;
  $('[data-next-box]').hidden = false;
}

if (games.length === 0) {
  $('[data-empty]').hidden = false;
} else {
  const log = $('[data-log]');
  games.forEach((g, i) => {
    const li = document.createElement('li');
    const r = played(g) ? result(g) : '';
    li.className = r ? `r-${r.toLowerCase()}` : 'upcoming';
    li.innerHTML = '<span class="n"></span><span><b></b><small></small></span><span class="score"></span>';
    li.querySelector('.n').textContent = `#${i + 1}`;
    li.querySelector('b').textContent = g.title || `vs ${g.opp}`;
    li.querySelector('small').textContent = [when(g), g.title ? `vs ${g.opp}` : '', g.playoff ? 'Playoffs' : ''].filter(Boolean).join(' · ');
    li.querySelector('.score').textContent = r ? `${r} ${g.us}-${g.them}` : 'TBA';
    log.appendChild(li);
  });
}

// ---- roster -------------------------------------------------------------

// assembled here so simple scrapers don't harvest the address
const address = `${CONTACT.user}@${CONTACT.domain}`;
const mailto = `mailto:${address}?subject=${encodeURIComponent(CONTACT.subject)}`;

const roster = $('[data-roster]');
ROSTER.forEach(p => {
  const li = document.createElement('li');
  if (p.open) {
    li.className = 'open';
    li.innerHTML = '<div class="av">?</div><b>This could be you</b><a data-mail>Join us</a>';
  } else {
    li.innerHTML = '<div class="av"></div><b></b><small></small>';
    li.querySelector('.av').textContent = p.name.trim().charAt(0).toUpperCase();
    li.querySelector('b').textContent = p.name;
    li.querySelector('small').textContent = p.note || '';
  }
  roster.appendChild(li);
});

const named = ROSTER.filter(p => !p.open).length;
const open = ROSTER.filter(p => p.open).length;
$('[data-roster-sub]').textContent = open
  ? `${named} signed up, ${open} ${open === 1 ? 'spot' : 'spots'} open.`
  : `Full roster of ${named}. Ready to play.`;

// With no open spots the box stays, for subs and next season.
if (!open) $('[data-join-text]').textContent = "The roster's full for now. Want to sub or play next season? Get in touch.";
$('[data-contact]').textContent = CONTACT.label || 'Contact us';
$('[data-email]').textContent = address;
document.querySelectorAll('[data-contact], [data-mail]').forEach(a => { a.href = mailto; });

// Renders the page from roster.js (ROSTER, JOIN) and season.js (SEASON, GAMES).
// You shouldn't need to edit this file to update the team or the record.

const $ = sel => document.querySelector(sel);
const NUM_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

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
$('[data-season-sub]').textContent = `${SEASON.season} · ${SEASON.league}`;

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
const hasJoin = Boolean(JOIN.joinUrl);
const joinLink = (el, text) => {
  if (hasJoin) {
    el.href = JOIN.joinUrl;
    el.textContent = text;
    if (/^https?:/.test(JOIN.joinUrl)) { el.target = '_blank'; el.rel = 'noopener'; }
  } else {
    el.removeAttribute('href');
    el.classList.add('soon');
    el.textContent = 'Join link coming soon';
  }
};

const crew = $('[data-crew]');
ROSTER.forEach(p => {
  const li = document.createElement('li');
  if (p.open) {
    li.className = 'open';
    li.innerHTML = '<div class="av">?</div><b>This could be you</b><small>Open spot</small>';
    if (hasJoin) {
      const a = document.createElement('a');
      joinLink(a, 'Join us');
      li.appendChild(a);
    }
  } else {
    li.innerHTML = '<div class="av"></div><b></b><small></small>';
    li.querySelector('.av').textContent = p.name.trim().charAt(0).toUpperCase();
    li.querySelector('b').textContent = p.name;
    li.querySelector('small').textContent = p.note || '';
  }
  crew.appendChild(li);
});

const named = ROSTER.filter(p => !p.open).length;
const open = ROSTER.filter(p => p.open).length;
$('[data-crew-sub]').textContent = open
  ? `${named} on board, ${open} ${open === 1 ? 'spot' : 'spots'} open.`
  : `Full crew of ${named}. Fully submerged.`;

if (open) {
  $('[data-open-count]').textContent = NUM_WORDS[open] || open;
  $('[data-open-word]').textContent = open === 1 ? 'spot' : 'spots';
  joinLink($('[data-join]'), JOIN.joinLabel || 'Ask to join');
} else {
  $('[data-join-box]').hidden = true;
}

// ---- bubbles ------------------------------------------------------------
const bubbles = $('.bubbles');
for (let i = 0; i < 14; i++) {
  const b = document.createElement('i');
  const size = 6 + Math.random() * 18;
  Object.assign(b.style, {
    left: `${Math.random() * 100}%`, width: `${size}px`, height: `${size}px`,
    animationDuration: `${9 + Math.random() * 12}s`, animationDelay: `${-Math.random() * 20}s`,
  });
  bubbles.appendChild(b);
}

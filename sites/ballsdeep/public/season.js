// Season record. Add one line per game, oldest first. The page works out
// the W-L-T record, the results list and the next game from this list.
//
//   date:    'YYYY-MM-DD'
//   time:    optional, shown as written, e.g. '11:30 AM'
//   opp:     the other team's name
//   court:   optional court number
//   us/them: games won by each side. Leave both out until it's played.
//   title:   optional headline for the game, e.g. 'Deep End Debut'
//   playoff: true for playoff games (kept out of the regular season record)
//
// Example (delete the // to use it):
//   { date: '2027-01-09', time: '11:30 AM', opp: 'Dink Floyd', court: 3, us: 7, them: 4, title: 'Deep End Debut' },

const SEASON = {
  league: 'PrideSports Fort Lauderdale',
  season: 'Winter 2027',
};

const GAMES = [
];

// The roster. Edit names here; the page renders whatever is in this list.
// note: optional short line under a name (keep it fun, no contact details).
// { open: true } is a recruiting slot. Replace it with a name when someone joins.
const ROSTER = [
  { name: 'Karl', note: '' },
  { name: 'Jim', note: '' },
  { name: 'Rich', note: '' },
  { open: true },
  { open: true },
];

// How recruits get in touch. Leave joinUrl empty until you pick a method
// (a sign-up link, a mailto: link, a group chat invite...).
// While it's empty, the button says the join link is coming soon.
const JOIN = {
  joinUrl: '',
  joinLabel: 'Ask to join',
};

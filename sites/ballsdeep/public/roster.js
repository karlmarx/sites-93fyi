// The roster. Edit names here; the page renders whatever is in this list.
// note: optional short line under a name (keep it fun, no contact details).
// { open: true } is a recruiting slot. Replace it with a name when someone joins.
const ROSTER = [
  { name: 'Karl', note: '' },
  { name: 'Jim', note: '' },
  { name: 'Rich', note: '' },
  { name: 'Mark', note: '' },
  { name: 'Ted', note: '' },
  { name: 'Stephan', note: '' },
];

// The "Contact us" button in the recruiting box (and the "Join us" links on open cards).
// The address is split in two so simple spam scrapers don't pick it up from the page.
// Keep personal phone numbers and emails off the page.
const CONTACT = {
  user: 'team',
  domain: 'ballsdeep.men',
  subject: 'I want to play for Balls Deep',
  label: 'Contact us',
};

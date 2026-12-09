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

// The "Contact us" button in the recruiting box. Recruits use it to reach the team.
// TODO: set url once the contact method is picked (a form link, a mailto: address,
// a group chat invite...). Keep personal phone numbers and emails off the page.
// While url is empty the button points at #contact and goes nowhere.
const CONTACT = {
  url: '',
  label: 'Contact us',
};

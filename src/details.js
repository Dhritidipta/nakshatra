import { partnersOf } from './atlas.js';
import { day, make, makeButton, plural } from './dom.js';
import { nameOf } from './paths.js';
import { authorsOf, filesKnownBy } from './people.js';

const RECENT_COMMITS = 5;
const MAX_NAMES = 6;
const MAX_FILES = 12;

/** What the panel says about one file, as a list of elements. `onFile` is called with a file that is clicked. */
export function describeFile(atlas, file, onFile) {
  const partners = partnersOf(atlas, file);
  return [
    make('h2', { text: file.path }),
    make('p', { text: `${lifeOf(atlas, file)} By ${namesOf(file)}.` }),
    ...(partners.length
      ? [
        make('h3', { text: 'Changes together with' }),
        make('ul', {}, ...partners.map(({ other, together, strength }) => make('li', {},
          makeButton(other.path, () => onFile(other)),
          make('span', { text: `${Math.round(strength * 100)}% of ${Math.round(together / strength)}` })))),
      ]
      : [make('p', { text: 'It has no steady companions. It usually changes alone.' })]),
    make('h3', { text: file.touches.length > 1 ? 'Latest commits' : 'Its only commit' }),
    make('ol', { className: 'commits' }, ...file.touches.slice(-RECENT_COMMITS).reverse()
      .map((index) => describeCommit(atlas.commits[index]))),
  ];
}

function lifeOf(atlas, file) {
  const last = day(atlas.commits[file.touches.at(-1)].time);
  const end = file.died === null ? `last on ${last}` : `deleted on ${last}`;
  if (!atlas.isWhole) return `${plural(file.touches.length, 'commit')} in this time, ${end}.`;
  return `${plural(file.touches.length, 'commit')}, first on ${day(atlas.commits[file.touches[0]].time)} and ${end}.`;
}

function namesOf(file) {
  const authors = authorsOf(file);
  const names = authors.slice(0, MAX_NAMES).map(({ person, commits }) => `${person.name} (${commits.toLocaleString('en-IN')})`);
  const others = authors.length - names.length;
  return [...names, ...(others ? [plural(others, 'other')] : [])].join(', ');
}

const describeCommit = ({ subject, author, time }) => make('li', {},
  make('span', { text: subject || 'No message' }),
  make('small', { text: `${author}, ${day(time)}` }));

/** Files worth a look before committing, as list items. `suggestions` come from likelyForgotten(). */
export const describeForgotten = (suggestions, onFile) => suggestions.map(({ file, because, together, of }) => make('li', {},
  makeButton(file.path, () => onFile(file)),
  make('small', { text: `Changed in ${together} of the ${plural(of, 'commit')} that touched ${nameOf(because.path)}` })));

/** What the panel says about one person. */
export function describePerson(atlas, person, onFile) {
  const known = filesKnownBy(atlas, person);
  const alone = known.filter((file) => file.authors.size === 1).length;
  const share = Math.round((person.commits / atlas.commits.length) * 100);
  const knows = known.length
    ? `Made at least half of the commits to ${plural(known.length, 'file')}${alone ? `, ${alone} of them with nobody else` : ''}.`
    : 'Made at least half of the commits to no file that still exists.';
  return [
    make('h2', { text: person.name }),
    make('p', { text: `${plural(person.commits, 'commit')}, ${share || 'under 1'}% of them all. ${knows}` }),
    ...(known.length ? [
      make('h3', { text: 'Ask them about' }),
      make('ul', {}, ...known.slice(0, MAX_FILES).map((file) => make('li', {},
        makeButton(file.path, () => onFile(file)),
        make('span', { text: plural(file.touches.length, 'commit') })))),
    ] : []),
  ];
}

/** Someone knows a file well when they made at least this share of its commits. */
const SHARE_TO_KNOW = 0.5;
const MIN_COMMITS_TO_KNOW = 2;
/** Dependabot, renovate[bot], "GitLab Dependency Bot": there is nobody to ask. */
const BOT = /(\bbot|\[bot\]|dependabot|renovate)$/i;

/**
 * Finds who wrote the commits, busiest first: { name, emails, commits, isBot }.
 * People commit from work, from home and through GitHub, with a different
 * address each time, so addresses that share a full name are one person.
 */
export function findPeople(commits) {
  const byEmail = new Map();
  const byName = new Map();
  for (const { email, author } of commits) {
    const name = fullNameOf(author);
    const person = byEmail.get(email) ?? (name && byName.get(name)) ?? { name: author, emails: new Set(), commits: 0, isBot: false };
    person.emails.add(email);
    person.commits += 1;
    person.name = author;
    byEmail.set(email, person);
    if (name && !byName.has(name)) byName.set(name, person);
  }
  const people = [...new Set(byEmail.values())].sort((a, b) => b.commits - a.commits);
  for (const person of people) person.isBot = BOT.test(person.name);
  return { people, byEmail };
}

/** A first name alone is not enough: two people called Rahul can work on one project. */
function fullNameOf(author) {
  const words = author.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 1 ? words.join(' ') : null;
}

/** The files that still exist and that this person made at least half the commits to, busiest first. */
export function filesKnownBy(atlas, person) {
  return atlas.files
    .filter((file) => file.died === null
      && file.touches.length >= MIN_COMMITS_TO_KNOW
      && (file.authors.get(person) ?? 0) / file.touches.length >= SHARE_TO_KNOW)
    .sort((a, b) => b.touches.length - a.touches.length);
}

/** The people who changed a file, most commits first. */
export const authorsOf = (file) => [...file.authors]
  .map(([person, commits]) => ({ person, commits }))
  .sort((a, b) => b.commits - a.commits);

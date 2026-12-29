import { hiddenPairs, isGenerated } from './atlas.js';
import { nameOf } from './paths.js';

const DAY = 86400;
const MIN_COMMITS_FOR_HABITS = 20;
/** Lists of dependencies change often without being hard to work with. */
const DEPENDENCIES = /(^|\/)(package\.json|go\.mod|Cargo\.toml|pom\.xml|requirements[^/]*\.txt|Gemfile|composer\.json|[^/]+\.csproj)$/;

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const percent = (part, whole) => Math.round((part / whole) * 100);

/**
 * What the chart is worth looking at for. Each finding has a heading, one
 * sentence, and the files it is about. Findings without evidence are left out.
 */
export function findFindings(atlas) {
  const alive = atlas.files.filter((file) => file.died === null);
  return [
    brightest(atlas, alive),
    boundTogether(atlas),
    oneKeeper(atlas, alive),
    longAsleep(atlas, alive),
    hours(atlas),
  ].filter(Boolean);
}

function brightest(atlas, alive) {
  const [file] = alive.filter((one) => !isGenerated(one) && !DEPENDENCIES.test(one.path)).sort((a, b) => b.touches.length - a.touches.length);
  if (!file || file.touches.length < 3) return null;
  const share = percent(file.touches.length, atlas.commits.length);
  return {
    title: 'Brightest star',
    text: `${nameOf(file.path)} changed in ${plural(file.touches.length, 'commit')}, ${share}% of them all. If it is also hard to read, tidy it first.`,
    files: [file],
  };
}

function boundTogether(atlas) {
  const [pair] = hiddenPairs(atlas);
  if (!pair) return null;
  const { a, b, together } = pair;
  const either = a.touches.length + b.touches.length - together;
  return {
    title: 'Bound across the sky',
    text: `${nameOf(a.path)} and ${nameOf(b.path)} live in different folders but changed together in ${together} of the ${either} commits that touched either. Something connects them that the folders don't show.`,
    files: [a, b],
  };
}

function oneKeeper(atlas, alive) {
  if (atlas.people.length < 2) return null;
  const keeperOf = (file) => [...file.authors.keys()][0];
  const kept = alive.filter((file) => file.touches.length >= 5 && file.authors.size === 1 && !keeperOf(file).isBot);
  if (!kept.length) return null;
  const byPerson = Map.groupBy(kept, keeperOf);
  const [{ name }, files] = [...byPerson].sort((a, b) => b[1].length - a[1].length)[0];
  return {
    title: 'One keeper',
    text: `Only ${name} ${atlas.isWhole ? 'has ever changed' : 'changed'} ${files.length === 1 ? nameOf(files[0].path) : `these ${files.length} busy files`}${atlas.isWhole ? '' : ' in this time'}. Worth showing someone else around.`,
    files,
  };
}

function longAsleep(atlas, alive) {
  const lastTouch = (file) => atlas.commits[file.touches.at(-1)].time;
  const cutoff = atlas.to - Math.max(180 * DAY, (atlas.to - atlas.from) * 0.5);
  const asleep = alive.filter((file) => lastTouch(file) < cutoff);
  if (!asleep.length || cutoff < atlas.from) return null;
  return {
    title: 'Long asleep',
    text: `${plural(asleep.length, 'file')} of ${alive.length} ${asleep.length === 1 ? 'has' : 'have'} not changed in the last ${Math.round((atlas.to - cutoff) / (30.4 * DAY))} months. Finished, or forgotten?`,
    files: asleep,
  };
}

function hours(atlas) {
  if (atlas.commits.length < MIN_COMMITS_FOR_HABITS) return null;
  const isLate = ({ hour }) => hour >= 22 || hour < 5;
  const late = percent(atlas.commits.filter(isLate).length, atlas.commits.length);
  const counts = Array(24).fill(0);
  for (const { hour } of atlas.commits) counts[hour] += 1;
  const peak = counts.indexOf(Math.max(...counts));
  const label = `${peak % 12 || 12} ${peak < 12 ? 'am' : 'pm'}`;
  return {
    title: 'Observing hours',
    text: `The busiest hour is ${label}. ${late >= 25
      ? `${late}% of commits were made between 10 pm and 5 am, which suits an astronomer.`
      : `Only ${late}% of commits were made between 10 pm and 5 am. Sensible.`}`,
    files: [],
  };
}

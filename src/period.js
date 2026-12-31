const DAY = 86400;

/** The stretches of history to choose from, longest first. */
export const PERIODS = [
  { id: 'all', name: 'Its whole history', days: Infinity },
  { id: 'year', name: 'Its last year', days: 365 },
  { id: 'quarter', name: 'Its last three months', days: 91 },
  { id: 'month', name: 'Its last month', days: 30 },
];

const newestOf = (commits) => commits.reduce((newest, { time }) => Math.max(newest, time), 0);

/** Counted back from the last commit, so that a project nobody works on any more has a last year too. */
export function commitsWithin(commits, { days }) {
  const start = newestOf(commits) - days * DAY;
  return commits.filter(({ time }) => time >= start);
}

/** The periods worth offering: the whole, and those that really are shorter. */
export function periodsFor(commits) {
  let count = Infinity;
  return PERIODS.filter((period) => {
    const within = commitsWithin(commits, period).length;
    const isShorter = within < count;
    count = within;
    return isShorter;
  });
}

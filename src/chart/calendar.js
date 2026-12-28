const DAY = 86400;
const MAX_MARKS = 12;

// Steps a calendar would use, smallest first. The first that is not crowded wins.
const STEPS = [
  ...[1, 2, 7, 14].map((days) => ({ days })),
  ...[1, 2, 3, 6, 12, 24, 60, 120].map((months) => ({ months })),
];

/** Labelled dates between two times (in seconds), on whole days, months or years. */
export function calendarMarks(from, to) {
  const step = STEPS.find(({ days, months }) => (to - from) / DAY / (days ?? months * 30.4) <= MAX_MARKS) ?? STEPS.at(-1);
  const marks = [];
  for (let date = firstMark(from, step); date.getTime() / 1000 <= to; date = nextMark(date, step)) {
    marks.push({ time: date.getTime() / 1000, text: label(date, step) });
  }
  return marks.length ? marks : [{ time: from, text: label(new Date(from * 1000), { days: 1 }) }];
}

function firstMark(from, { months }) {
  const start = new Date(from * 1000);
  if (!months) return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  const next = start.getFullYear() * 12 + start.getMonth() + 1;
  return new Date(0, Math.ceil(next / months) * months - 1900 * 12);
}

function nextMark(date, { days = 0, months = 0 }) {
  return new Date(date.getFullYear(), date.getMonth() + months, date.getDate() + days);
}

function label(date, { days, months }) {
  if (days) return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  if (months >= 12 || date.getMonth() === 0) return String(date.getFullYear());
  return date.toLocaleDateString('en-GB', { month: 'long' });
}

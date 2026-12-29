import { toHex } from './pack.js';

const decoder = new TextDecoder();
const SPACE = 32;
const TREE_MODE = '40000';

/** Loose objects start with "type size\0" before their content. */
export function parseLoose(bytes) {
  const end = bytes.indexOf(0);
  const [type] = decoder.decode(bytes.subarray(0, end)).split(' ');
  return { type, data: bytes.subarray(end + 1) };
}

export function parseCommit(id, data) {
  const text = decoder.decode(data);
  const split = text.indexOf('\n\n');
  const header = split < 0 ? text : text.slice(0, split);
  const commit = { id, tree: '', parents: [], author: '', email: '', time: 0, hour: 0, subject: '' };
  for (const line of header.split('\n')) {
    if (line.startsWith('tree ')) commit.tree = line.slice(5);
    else if (line.startsWith('parent ')) commit.parents.push(line.slice(7));
    else if (line.startsWith('author ')) Object.assign(commit, parsePerson(line.slice(7)));
  }
  if (split >= 0) [commit.subject] = text.slice(split + 2).trimStart().split('\n');
  return commit;
}

function parsePerson(text) {
  const match = /^(.*?) ?<(.*?)> (\d+) ([+-])(\d\d)(\d\d)$/.exec(text);
  if (!match) return { author: text, email: '', time: 0, hour: 0 };
  const [, author, email, seconds, sign, hours, minutes] = match;
  const offset = (Number(hours) * 60 + Number(minutes)) * (sign === '-' ? -60 : 60);
  const time = Number(seconds);
  // The hour on the author's own clock, which is what "late at night" means.
  const hour = Math.floor((((time + offset) % 86400) + 86400) % 86400 / 3600);
  return { author, email: email.toLowerCase(), time, hour };
}

/** Returns a Map from entry name to { id, mode, isTree }. */
export function parseTree(data) {
  const entries = new Map();
  let position = 0;
  while (position < data.length) {
    const space = data.indexOf(SPACE, position);
    const end = data.indexOf(0, space);
    // Without this, a damaged tree would be read from the start again, for ever.
    if (space < 0 || end < 0) throw new Error('This repository has a damaged folder listing.');
    const mode = decoder.decode(data.subarray(position, space));
    const name = decoder.decode(data.subarray(space + 1, end));
    entries.set(name, { id: toHex(data, end + 1), mode, isTree: mode === TREE_MODE });
    position = end + 21;
  }
  return entries;
}

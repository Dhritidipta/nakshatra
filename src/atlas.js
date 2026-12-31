// Turns a list of commits into what the chart shows: files as stars, and pairs
// of files that keep changing together as the lines between them.

import { folderOf } from './paths.js';
import { findPeople } from './people.js';

/** Bulk commits (a reformat, a vendored library) say nothing about coupling. */
const MAX_FILES_FOR_COUPLING = 24;
const MIN_SHARED_COMMITS = 3;
const MIN_STRENGTH = 0.25;
/** Written by tools, not by people. */
const GENERATED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|[^/]+\.lock|packages\.lock\.json|go\.sum|dist\/.*|node_modules\/.*)$/;

export const isGenerated = (file) => GENERATED.test(file.path);

/** `isWhole` says whether these are all the commits there are, or only a part of the history. */
export function buildAtlas(commits, { isWhole = true } = {}) {
  const { people, byEmail } = findPeople(commits);
  const { files, filesInCommit } = followFiles(commits, byEmail);
  const shared = countShared(files, filesInCommit);
  return {
    files,
    commits,
    shared,
    pairs: findPairs(shared),
    people: people.filter((person) => !person.isBot),
    isWhole,
    from: Math.min(...commits.map((c) => c.time)),
    to: Math.max(...commits.map((c) => c.time)),
  };
}

/** Follows each file through edits, moves and deletion. */
function followFiles(commits, personByEmail) {
  const living = new Map();
  const files = [];
  const filesInCommit = commits.map(() => new Set());

  // History can start mid-way or cross branches, so any change can be the first seen of a file.
  function fileFor({ path, from }, index) {
    let file = living.get(path) ?? living.get(from);
    if (!file) {
      file = { path, touches: [], authors: new Map(), born: index, died: null };
      files.push(file);
    }
    return file;
  }

  function touch(file, index) {
    const person = personByEmail.get(commits[index].email);
    file.touches.push(index);
    file.authors.set(person, (file.authors.get(person) ?? 0) + 1);
    filesInCommit[index].add(file);
  }

  function remove(path, index) {
    const file = living.get(path);
    if (!file) return;
    file.died = index;
    living.delete(path);
    touch(file, index);
  }

  commits.forEach((commit, index) => {
    for (const change of commit.changes) {
      if (change.kind === 'deleted') {
        remove(change.path, index);
        continue;
      }
      const file = fileFor(change, index);
      if (change.kind === 'moved') {
        if (living.get(change.from) === file) living.delete(change.from);
        else remove(change.from, index);
      }
      file.path = change.path;
      living.set(change.path, file);
      touch(file, index);
    }
  });
  return { files, filesInCommit };
}

/** Every two files that changed together often enough to mean something: { a, b, together }. */
function countShared(files, filesInCommit) {
  const indexOf = new Map(files.map((file, i) => [file, i]));
  const shared = new Map();
  for (const group of filesInCommit) {
    if (group.size < 2 || group.size > MAX_FILES_FOR_COUPLING) continue;
    const members = [...group]
      .filter((file) => file.died === null && !isGenerated(file))
      .map((file) => indexOf.get(file))
      .sort((a, b) => a - b);
    for (let i = 0; i < members.length; i += 1) {
      for (let j = i + 1; j < members.length; j += 1) {
        const key = members[i] * files.length + members[j];
        shared.set(key, (shared.get(key) ?? 0) + 1);
      }
    }
  }
  return [...shared]
    .filter(([, together]) => together >= MIN_SHARED_COMMITS)
    .map(([key, together]) => ({ a: files[Math.floor(key / files.length)], b: files[key % files.length], together }));
}

/** Strength is the share of commits touching either file that touched both. */
function findPairs(shared) {
  return shared
    .map((pair) => ({ ...pair, strength: pair.together / (pair.a.touches.length + pair.b.touches.length - pair.together) }))
    .filter(({ strength }) => strength >= MIN_STRENGTH)
    .sort((x, y) => y.strength - x.strength || y.together - x.together);
}

/** The strongest partners of one file, best first. */
export function partnersOf(atlas, file, count = 5) {
  return atlas.pairs
    .filter((pair) => pair.a === file || pair.b === file)
    .slice(0, count)
    .map((pair) => ({ ...pair, other: pair.a === file ? pair.b : pair.a }));
}

/** Files that need each other but live in different folders, best evidence first. Tests are expected to. */
export function hiddenPairs(atlas) {
  const isTest = (path) => /(^|[/._-])(tests?|specs?|__tests__)([/._-]|$)/i.test(path) || /Tests?\.\w+$/.test(path);
  // Three shared commits out of three is weaker evidence than thirty out of fifty.
  const evidence = ({ together, strength }) => together * strength;
  return atlas.pairs
    .filter(({ a, b }) => folderOf(a.path) !== folderOf(b.path) && !isTest(a.path) && !isTest(b.path))
    .sort((x, y) => evidence(y) - evidence(x));
}

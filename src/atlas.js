// Turns a list of commits into what the chart shows: files as stars, and pairs
// of files that keep changing together as the lines between them.

/** Bulk commits (a reformat, a vendored library) say nothing about coupling. */
const MAX_FILES_FOR_COUPLING = 24;
const MIN_SHARED_COMMITS = 3;
const MIN_STRENGTH = 0.25;
const GENERATED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|[^/]+\.lock|packages\.lock\.json|go\.sum|dist\/.*|node_modules\/.*)$/;

export function folderOf(path) {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
}

export const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);

export function buildAtlas(commits) {
  const { files, filesInCommit } = followFiles(commits);
  return {
    files,
    commits,
    pairs: findPairs(files, filesInCommit),
    people: countPeople(commits),
    from: Math.min(...commits.map((c) => c.time)),
    to: Math.max(...commits.map((c) => c.time)),
  };
}

/** Follows each file through edits, deletion and exact renames. */
function followFiles(commits) {
  const living = new Map();
  const files = [];
  const filesInCommit = [];

  function touch(file, index) {
    file.touches.push(index);
    const { email } = commits[index];
    file.authors.set(email, (file.authors.get(email) ?? 0) + 1);
    filesInCommit[index].add(file);
  }

  commits.forEach((commit, index) => {
    filesInCommit.push(new Set());
    const deletedById = new Map();
    for (const change of commit.changes) {
      if (change.kind === 'deleted') deletedById.set(change.id, change.path);
    }
    for (const { path, kind, id } of commit.changes) {
      if (kind !== 'added') continue;
      const oldPath = deletedById.get(id);
      const moved = oldPath !== undefined && living.get(oldPath);
      if (moved) {
        living.delete(oldPath);
        deletedById.delete(id);
        moved.path = path;
        living.set(path, moved);
        touch(moved, index);
      } else {
        // History can start mid-way or cross branches, so "added" may repeat.
        const file = living.get(path) ?? { path, touches: [], authors: new Map(), born: index, died: null };
        if (!living.has(path)) files.push(file);
        living.set(path, file);
        touch(file, index);
      }
    }
    for (const { path, kind } of commit.changes) {
      if (kind === 'added') continue;
      let file = living.get(path);
      if (kind === 'deleted') {
        if (!file) continue;
        file.died = index;
        living.delete(path);
      } else if (!file) {
        file = { path, touches: [], authors: new Map(), born: index, died: null };
        files.push(file);
        living.set(path, file);
      }
      touch(file, index);
    }
  });
  return { files, filesInCommit };
}

/** Strength is the share of commits touching either file that touched both. */
function findPairs(files, filesInCommit) {
  const indexOf = new Map(files.map((file, i) => [file, i]));
  const shared = new Map();
  for (const group of filesInCommit) {
    if (group.size < 2 || group.size > MAX_FILES_FOR_COUPLING) continue;
    const members = [...group]
      .filter((file) => file.died === null && !GENERATED.test(file.path))
      .map((file) => indexOf.get(file))
      .sort((a, b) => a - b);
    for (let i = 0; i < members.length; i += 1) {
      for (let j = i + 1; j < members.length; j += 1) {
        const key = members[i] * files.length + members[j];
        shared.set(key, (shared.get(key) ?? 0) + 1);
      }
    }
  }
  const pairs = [];
  for (const [key, together] of shared) {
    if (together < MIN_SHARED_COMMITS) continue;
    const [a, b] = [files[Math.floor(key / files.length)], files[key % files.length]];
    const strength = together / (a.touches.length + b.touches.length - together);
    if (strength >= MIN_STRENGTH) pairs.push({ a, b, together, strength });
  }
  return pairs.sort((x, y) => y.strength - x.strength || y.together - x.together);
}

function countPeople(commits) {
  const people = new Map();
  for (const { email, author } of commits) {
    const person = people.get(email) ?? { email, name: author, commits: 0 };
    person.commits += 1;
    person.name = author;
    people.set(email, person);
  }
  return [...people.values()].sort((a, b) => b.commits - a.commits);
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

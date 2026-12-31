// How good are the suggestions in src/forgotten.js? For every commit in the newer
// half of a repository, hide one of its files at a time and see whether the
// history before that commit would have named it.
//
//   node tools/backtest.mjs ../some-repository
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { buildAtlas } from '../src/atlas.js';
import { likelyForgotten } from '../src/forgotten.js';
import { openRepository } from '../src/git/repository.js';

/** Rebuilding the atlas for every commit would be slow, so it is done after this many. */
const STEP = 50;
const MAX_FILES = 24;

function openFolder(root) {
  return {
    name: basename(root),
    async readFile(path) {
      try { return new Uint8Array(readFileSync(join(root, path))); } catch { return null; }
    },
    async list(path) {
      try {
        return readdirSync(join(root, path), { withFileTypes: true })
          .map((entry) => ({ name: entry.name, isFolder: entry.isDirectory() }));
      } catch { return []; }
    },
  };
}

const share = (part, whole) => `${Math.round((part / Math.max(1, whole)) * 100)}%`;

const root = resolve(process.argv[2] ?? '.');
const { commits } = await (await openRepository(openFolder(root))).readHistory();
const count = { hidden: 0, named: 0, spoke: 0, firstWasRight: 0, whole: 0, spokeForNothing: 0 };

for (let start = Math.floor(commits.length / 2); start < commits.length; start += STEP) {
  const atlas = buildAtlas(commits.slice(0, start));
  const living = new Map(atlas.files.filter((file) => file.died === null).map((file) => [file.path, file]));
  for (const { changes } of commits.slice(start, start + STEP)) {
    const files = [...new Set(changes.map(({ from, path }) => living.get(from ?? path)).filter(Boolean))];
    if (files.length < 2 || files.length > MAX_FILES) continue;
    count.whole += 1;
    if (likelyForgotten(atlas, files).length) count.spokeForNothing += 1;
    for (const hidden of files) {
      const suggested = likelyForgotten(atlas, files.filter((file) => file !== hidden)).map(({ file }) => file);
      count.hidden += 1;
      if (suggested.length) count.spoke += 1;
      if (suggested.includes(hidden)) count.named += 1;
      if (suggested[0] === hidden) count.firstWasRight += 1;
    }
  }
}

console.log(`${count.whole} commits tried.
A hidden file was named:                          ${share(count.named, count.hidden)}
The first suggestion was the hidden file:         ${share(count.firstWasRight, count.spoke)} of the times there was one
There was a suggestion though nothing was hidden: ${share(count.spokeForNothing, count.whole)}`);

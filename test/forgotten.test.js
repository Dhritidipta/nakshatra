import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAtlas } from '../src/atlas.js';
import { filesNamedIn, likelyForgotten } from '../src/forgotten.js';

const commit = (...paths) => ({
  id: '', author: 'A', email: 'a@x', time: 1e9, hour: 12, subject: '',
  changes: paths.map((path) => ({ kind: 'modified', path, id: '' })),
});
const times = (count, ...paths) => Array(count).fill(commit(...paths));
const pathsOf = (files) => files.map(({ path }) => path);

test('paths are found in a list, a status and a diff', () => {
  const atlas = buildAtlas([commit('src/a.js', 'src/b.js', 'README.md', 'my notes.txt', 'M.md')]);
  const named = (text) => pathsOf(filesNamedIn(text, atlas)).sort();
  assert.deepEqual(named('src/a.js\n./README.md\nsrc\\b.js\nM.md\nnowhere.js'), ['M.md', 'README.md', 'src/a.js', 'src/b.js']);
  assert.deepEqual(named(' M src/a.js\n?? new.js\nR  old.js -> src/b.js\nA  "my notes.txt"'), ['my notes.txt', 'src/a.js', 'src/b.js']);
  assert.deepEqual(named('M\tsrc/a.js\nR087\told.js\tsrc/b.js'), ['src/a.js', 'src/b.js']);
  assert.deepEqual(named('Changes not staged for commit:\n\tmodified:   src/a.js\n\tnew file:   x.js'), ['src/a.js']);
  assert.deepEqual(named('diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1 @@\n-README.md\n+src/b.js'), ['src/a.js']);
  assert.deepEqual(named(''), []);
});

test('a file that nearly always goes along is suggested, with the evidence', () => {
  const atlas = buildAtlas([...times(4, 'schema', 'migration', 'index'), ...times(1, 'schema'), ...times(20, 'index')]);
  const [schema, migration, index] = ['schema', 'migration', 'index'].map((path) => atlas.files.find((file) => file.path === path));
  const [first, ...rest] = likelyForgotten(atlas, [schema]);
  assert.deepEqual([first.because, first.together, first.of], [schema, 4, 5]);
  assert.deepEqual([first, ...rest].map(({ file }) => file.path).sort(), ['index', 'migration']);
  // The index changes all the time, which says nothing about the schema.
  assert.deepEqual(likelyForgotten(atlas, [index]), []);
  assert.deepEqual(likelyForgotten(atlas, [schema, migration, index]), []);
  assert.deepEqual(likelyForgotten(atlas, []), []);
});

test('two commits together are a coincidence', () => {
  const atlas = buildAtlas(times(2, 'a', 'b'));
  assert.deepEqual(likelyForgotten(atlas, atlas.files.slice(0, 1)), []);
});

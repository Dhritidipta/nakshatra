import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAtlas, hiddenPairs, partnersOf } from '../src/atlas.js';
import { calendarMarks } from '../src/chart/calendar.js';
import { groupByFolder, layOut, packCircles } from '../src/chart/layout.js';
import { findFindings } from '../src/findings.js';
import { createSample } from '../src/sample.js';

const DAY = 86400;

/** "+a ~b -c >d=e" means a was added, b modified, c deleted and d moved to e. */
function history(...rows) {
  const kinds = { '+': 'added', '~': 'modified', '-': 'deleted', '>': 'moved' };
  return rows.map((row, i) => {
    const [changes, email = 'a@x', hour = 12] = Array.isArray(row) ? row : [row];
    return {
      id: String(i), author: email, email, time: 1e9 + i * DAY, hour, subject: '',
      changes: changes.split(' ').map((token) => {
        const [first, second] = token.slice(1).split('=');
        const [path, from] = second ? [second, first] : [first];
        return { kind: kinds[token[0]], path, from, id: `${path}@${i}` };
      }),
    };
  });
}

const fileAt = (atlas, path) => atlas.files.find((file) => file.path === path);

test('counts touches, birth and death', () => {
  const atlas = buildAtlas(history('+a +b', '~a', '-b'));
  assert.deepEqual(fileAt(atlas, 'a').touches, [0, 1]);
  assert.equal(fileAt(atlas, 'a').died, null);
  assert.equal(fileAt(atlas, 'b').died, 2);
});

test('a moved file keeps its history', () => {
  const atlas = buildAtlas(history('+a', '>a=lib/a', '~lib/a'));
  assert.equal(atlas.files.length, 1);
  assert.deepEqual(fileAt(atlas, 'lib/a').touches, [0, 1, 2]);
});

test('a move seen from two branches is still one file', () => {
  const atlas = buildAtlas(history('+a', '>a=lib/a', '>a=lib/a', '~lib/a'));
  assert.equal(atlas.files.length, 1);
  const both = buildAtlas(history('+a +lib/a', '>a=lib/a'));
  assert.deepEqual(both.files.map(({ path, died }) => [path, died]).sort(), [['a', 1], ['lib/a', null]]);
});

test('a file that is deleted and later added again is a new star', () => {
  const atlas = buildAtlas(history('+a', '-a', '+a'));
  assert.equal(atlas.files.length, 2);
});

test('pairs need repeated evidence, and bulk commits do not count', () => {
  const bulk = Array.from({ length: 30 }, (_, i) => `~bulk${i}`).join(' ');
  const atlas = buildAtlas(history('+x/a +y/b +c', '~x/a ~y/b', '~x/a ~y/b', '~c', bulk, bulk, bulk));
  assert.equal(atlas.pairs.length, 1);
  assert.equal(atlas.pairs[0].strength, 1);
  assert.equal(partnersOf(atlas, fileAt(atlas, 'x/a'))[0].other.path, 'y/b');
});

test('hidden pairs skip files in one folder and tests with their subject', () => {
  const same = '~src/a ~src/b ~tests/a.test.js ~web/page';
  const pairs = hiddenPairs(buildAtlas(history(same.replaceAll('~', '+'), same, same)));
  const names = pairs.map(({ a, b }) => [a.path, b.path].sort().join(' '));
  assert.deepEqual(names.sort(), ['src/a web/page', 'src/b web/page']);
});

test('findings name the evidence and stay silent without it', () => {
  assert.deepEqual(findFindings(buildAtlas(history('+a'))), []);
  const rows = Array.from({ length: 24 }, (_, i) => [i % 2 ? '~x/a ~y/b' : '~z', i % 2 ? 'a@x' : 'b@x', 23]);
  const findings = Object.fromEntries(findFindings(buildAtlas(history(...rows))).map((f) => [f.title, f]));
  assert.match(findings['Bound across the sky'].text, /12 of the 12/);
  assert.match(findings['One keeper'].text, /2 busy files/);
  assert.match(findings['Observing hours'].text, /11 pm\. 100%/);
});

test('one big folder is opened up into its subfolders', () => {
  const files = Array.from({ length: 60 }, (_, i) => ({ path: `src/part${i % 4}/f${i}` }))
    .concat([{ path: 'README.md' }]);
  assert.deepEqual(groupByFolder(files).map((g) => g.prefix).sort(), ['', 'src/part0', 'src/part1', 'src/part2', 'src/part3']);
});

test('circles never overlap and all fit in the disc', () => {
  const circles = packCircles([5, 4, 3, 3, 2, 1, 1, 1]);
  circles.forEach((a, i) => {
    assert.ok(Math.hypot(a.x, a.y) + a.radius <= 1.000001);
    for (const b of circles.slice(i + 1)) {
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.radius + b.radius - 1e-9);
    }
  });
});

test('the sample sky is complete, repeatable and inside the disc', () => {
  const sky = layOut(buildAtlas(createSample()));
  assert.ok(sky.stars.length > 50);
  assert.ok(sky.lines.length > 10);
  for (const star of sky.stars) assert.ok(Math.hypot(star.x, star.y) < 1);
  const again = layOut(buildAtlas(createSample()));
  assert.deepEqual(again.stars.map((s) => [s.x, s.y]), sky.stars.map((s) => [s.x, s.y]));
});

test('lines never form a loop', () => {
  const sky = layOut(buildAtlas(createSample()));
  const joined = new Set(sky.lines.flatMap(({ from, to }) => [from, to]));
  assert.ok(sky.lines.length < joined.size);
});

test('the rim is marked on whole days, months or years, never too many', () => {
  const at = (...date) => new Date(...date).getTime() / 1000;
  const texts = (from, to) => calendarMarks(from, to).map((mark) => mark.text);
  assert.deepEqual(texts(at(2026, 0, 12), at(2026, 11, 17)).slice(0, 2), ['February', 'March']);
  assert.deepEqual(texts(at(2019, 4, 1), at(2024, 4, 1)).slice(0, 3), ['July', '2020', 'July']);
  assert.equal(texts(at(2026, 0, 5, 10), at(2026, 0, 5, 11)).length, 1);
  for (const years of [1, 3, 8, 20]) assert.ok(texts(at(2000, 0, 1), at(2000 + years, 0, 1)).length <= 13);
});

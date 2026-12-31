import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAtlas } from '../src/atlas.js';
import { findFindings } from '../src/findings.js';
import { authorsOf, filesKnownBy, findPeople } from '../src/people.js';
import { commitsWithin, PERIODS, periodsFor } from '../src/period.js';

const DAY = 86400;
const by = (author, email, path = 'a', day = 0) => ({
  id: '', author, email, time: 1e9 + day * DAY, hour: 12, subject: '',
  changes: [{ kind: 'modified', path, id: '' }],
});

test('one person with two addresses is counted once', () => {
  const { people } = findPeople([by('Asha Rao', 'asha@work'), by('asha  rao', 'asha@home'), by('Asha Rao', 'asha@home')]);
  assert.deepEqual(people.map(({ commits, emails }) => [commits, [...emails]]), [[3, ['asha@work', 'asha@home']]]);
});

test('a changed name keeps its address, and a first name alone joins nobody', () => {
  assert.equal(findPeople([by('asha', 'asha@work'), by('Asha Rao', 'asha@work')]).people.length, 1);
  assert.equal(findPeople([by('Rahul', 'rahul@one'), by('Rahul', 'rahul@two')]).people.length, 2);
});

test('bots are not people, and what they update is not the brightest star', () => {
  const bot = Array(4).fill(by('renovate[bot]', 'bot@x', 'package.json'));
  const atlas = buildAtlas([...bot, by('Abbot', 'a@x'), by('Abbot', 'a@x'), by('Abbot', 'a@x')]);
  assert.deepEqual(atlas.people.map(({ name }) => name), ['Abbot']);
  assert.match(findFindings(atlas).find(({ title }) => title === 'Brightest star').text, /^a changed in 3 commits/);
});

test('people know the files they made most of the commits to', () => {
  const atlas = buildAtlas([
    by('A', 'a@x', 'mine'), by('A', 'a@x', 'mine'), by('B', 'b@x', 'mine'),
    by('B', 'b@x', 'theirs'), by('B', 'b@x', 'theirs'), by('B', 'b@x', 'once'),
  ]);
  const [b, a] = atlas.people;
  assert.deepEqual(filesKnownBy(atlas, a).map((file) => file.path), ['mine']);
  assert.deepEqual(filesKnownBy(atlas, b).map((file) => file.path), ['theirs']);
  const mine = atlas.files.find((file) => file.path === 'mine');
  assert.deepEqual(authorsOf(mine).map(({ person, commits }) => [person.name, commits]), [['A', 2], ['B', 1]]);
});

test('periods count back from the last commit, and only shorter ones are offered', () => {
  const commits = [0, 300, 500, 580, 600].map((day) => by('A', 'a@x', 'a', day));
  assert.deepEqual(PERIODS.map((period) => commitsWithin(commits, period).length), [5, 4, 2, 2]);
  assert.deepEqual(periodsFor(commits).map(({ id }) => id), ['all', 'year', 'quarter']);
  assert.deepEqual(periodsFor(commits.slice(0, 1)).map(({ id }) => id), ['all']);
});

test('a part of the history never claims to be all of it', () => {
  const commits = [...Array(5).fill(by('A', 'a@x', 'mine')), by('B', 'b@x', 'other')];
  const keeper = (options) => findFindings(buildAtlas(commits, options)).find(({ title }) => title === 'One keeper').text;
  assert.match(keeper(), /has ever changed/);
  assert.match(keeper({ isWhole: false }), /changed mine in this time/);
});

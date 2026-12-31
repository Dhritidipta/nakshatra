// These tests build real repositories with the git command and check that the
// reader sees exactly what git itself reports.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { parseTree } from '../src/git/objects.js';
import { inflate } from '../src/git/inflate.js';
import { openRepository } from '../src/git/repository.js';
import { createRandom } from '../src/random.js';

let root;
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

const diskFolder = () => ({
  async readFile(path) {
    try { return new Uint8Array(readFileSync(join(root, path))); } catch { return null; }
  },
  async list(path) {
    try {
      return readdirSync(join(root, path), { withFileTypes: true })
        .map((entry) => ({ name: entry.name, isFolder: entry.isDirectory() }));
    } catch { return []; }
  },
});

function write(path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function commit(subject, day, zone = '+0530') {
  git('add', '-A');
  const date = `2026-01-${String(day).padStart(2, '0')}T23:15:00${zone}`;
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', subject], {
    cwd: root, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

/** The same history as told by git, in the shape readHistory returns. */
function historyFromGit() {
  const kinds = { A: 'added', M: 'modified', D: 'deleted' };
  return git('log', '--no-merges', '--reverse', '--find-renames=50%', '--root', '--name-status', '--format=%x01%H%x09%s')
    .split('\x01').slice(1).map((block) => {
      const [head, ...rows] = block.trim().split('\n').filter(Boolean);
      const [id, subject] = head.split('\t');
      const changes = rows.map((row) => row.split('\t'))
        .map(([kind, path, movedTo]) => (movedTo ? `moved ${path} to ${movedTo}` : `${kinds[kind]} ${path}`));
      return { id, subject, changes: changes.sort() };
    });
}

async function historyFromReader(options) {
  const repository = await openRepository(diskFolder());
  const { commits } = await repository.readHistory(options);
  const describe = ({ kind, from, path }) => (from ? `moved ${from} to ${path}` : `${kind} ${path}`);
  return commits.map(({ id, subject, changes }) => ({ id, subject, changes: changes.map(describe).sort() }));
}

before(() => {
  root = mkdtempSync(join(tmpdir(), 'nakshatra-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Asha');
  git('config', 'user.email', 'Asha@Example.com');
  const random = createRandom(3);
  const longText = () => Array.from({ length: 200 }, () => `line ${Math.floor(random.next() * 1e9)}`).join('\n');
  write('README.md', 'hello');
  write('src/app/main.js', longText());
  commit('First: with a > sign', 1);
  for (let day = 2; day <= 12; day += 1) {
    write('src/app/main.js', `${readFileSync(join(root, 'src/app/main.js'), 'utf8')}\nday ${day}`);
    write(`src/pages/page ${day}.html`, `<p>${day}</p>`);
    commit(`Day ${day}`, day);
  }
  git('checkout', '-q', '-b', 'topic', 'HEAD~4');
  write('docs/नोट.md', 'unicode name');
  commit('On a branch', 13);
  git('checkout', '-q', 'main');
  git('-c', 'commit.gpgsign=false', 'merge', '-q', '--no-edit', 'topic');
  unlinkSync(join(root, 'README.md'));
  rmSync(join(root, 'src/pages'), { recursive: true });
  write('src/pages', 'a file where a folder was');
  commit('Swap a folder for a file', 14);
  for (const name of ['orders', 'riders', 'menu']) write(`old/${name}/index.js`, longText());
  write('old/empty.txt', '');
  commit('Add things to move', 15);
  for (const name of ['orders', 'riders']) {
    const moved = readFileSync(join(root, `old/${name}/index.js`), 'utf8');
    write(`server/${name}/index.js`, `// ${name}\n${moved.split('\n').slice(20).join('\n')}`);
  }
  write('server/kitchen.js', readFileSync(join(root, 'old/menu/index.js')));
  write('server/unrelated.js', longText());
  rmSync(join(root, 'old'), { recursive: true });
  commit('Move, edit and rename at once', 16);
  git('update-index', '--chmod=+x', 'src/app/main.js');
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Only a mode change'], { cwd: root });
  git('config', 'core.quotepath', 'off');
});

after(() => rmSync(root, { recursive: true, force: true }));

test('inflate agrees with zlib at every compression level', () => {
  const random = createRandom(1);
  const samples = [
    Buffer.alloc(0),
    Buffer.from('a'),
    Buffer.from('abcabcabc'.repeat(9000)),
    Buffer.from(Array.from({ length: 70000 }, () => Math.floor(random.next() * 256))),
    readFileSync(new URL('../src/git/inflate.js', import.meta.url)),
  ];
  for (const sample of samples) {
    for (const level of [0, 1, 6, 9]) {
      const packed = Buffer.concat([Buffer.from([1, 2, 3]), deflateSync(sample, { level }), Buffer.from('trailing')]);
      assert.ok(Buffer.from(inflate(new Uint8Array(packed), 3)).equals(sample));
      assert.ok(Buffer.from(inflate(new Uint8Array(packed), 3, sample.length)).equals(sample));
    }
  }
});

test('inflate rejects damaged data instead of looping or guessing', () => {
  const packed = new Uint8Array(deflateSync(Buffer.from('some text to compress, some text to compress')));
  assert.throws(() => inflate(packed.subarray(0, 12)));
  assert.throws(() => inflate(new Uint8Array([1, 2, 3, 4])), /Not a zlib stream/);
});

test('reads a repository of loose objects', async () => {
  assert.deepEqual(await historyFromReader(), historyFromGit());
});

test('reads commits in the author\'s own time zone', async () => {
  const repository = await openRepository(diskFolder());
  const { commits } = await repository.readHistory();
  assert.equal(commits[0].hour, 23);
  assert.equal(commits[0].author, 'Asha');
  assert.equal(commits[0].email, 'asha@example.com');
});

test('reads a repository after gc, with deltas and packed refs', async () => {
  git('gc', '-q', '--aggressive', '--prune=now');
  assert.match(git('count-objects', '-v'), /^count: 0$/m);
  assert.match(git('verify-pack', '-v', join('.git/objects/pack', readdirSync(join(root, '.git/objects/pack')).find((f) => f.endsWith('.idx')))), /chain length/);
  assert.deepEqual(await historyFromReader(), historyFromGit());
});

test('follows a file that moved and was edited in one commit', async () => {
  const { changes } = (await historyFromReader()).find(({ subject }) => subject.startsWith('Move, edit'));
  assert.deepEqual(changes, [
    'added server/unrelated.js',
    'deleted old/empty.txt',
    'moved old/menu/index.js to server/kitchen.js',
    'moved old/orders/index.js to server/orders/index.js',
    'moved old/riders/index.js to server/riders/index.js',
  ]);
});

test('stops at the limit and says so', async () => {
  const repository = await openRepository(diskFolder());
  const { commits, truncated } = await repository.readHistory({ limit: 5 });
  assert.ok(commits.length <= 5);
  assert.equal(truncated, true);
});

test('explains an empty branch', async () => {
  const head = readFileSync(join(root, '.git/HEAD'), 'utf8');
  renameSync(join(root, '.git/HEAD'), join(root, '.git/HEAD.kept'));
  writeFileSync(join(root, '.git/HEAD'), 'ref: refs/heads/nothing\n');
  await assert.rejects(openRepository(diskFolder()), /"nothing" has no commits yet/);
  writeFileSync(join(root, '.git/HEAD'), head);
});

test('a damaged folder listing is reported instead of read for ever', () => {
  assert.throws(() => parseTree(new TextEncoder().encode('100644 name without an end')), /damaged/);
});

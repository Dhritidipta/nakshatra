import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { findRepositories, fromZip } from '../src/folder.js';
import { openRepository } from '../src/git/repository.js';

let root;
/** A zip file holding `files`, a list of [path, content, packed?]. */
function zipOf(files, { name, comment = '' }) {
  const body = [];
  const contents = [];
  let offset = 0;
  for (const [path, content, isPacked = true] of files) {
    const data = isPacked ? deflateRawSync(content) : Buffer.from(content);
    const label = Buffer.from(path);
    // The two headers share these fields: version, flags, method, time, date, checksum, sizes, name length.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(isPacked ? 8 : 0, 4);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(content.length, 18);
    shared.writeUInt16LE(label.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    body.push(Buffer.from('PK\x03\x04'), shared, label, data);
    contents.push(Buffer.from('PK\x01\x02\0\0'), shared, place, label);
    offset += 30 + label.length + data.length;
  }
  const table = Buffer.concat(contents);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06');
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(table.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Object.assign(new Blob([...body, table, end, comment]), { name });
}

/** Every file under `path`, ready for zipOf, with `prefix` in front of its name. */
function filesIn(path, prefix = '') {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const [inner, label] = [join(path, entry.name), `${prefix}${entry.name}`];
    return entry.isDirectory() ? filesIn(inner, `${label}/`) : [[label, readFileSync(inner)]];
  });
}

before(() => {
  root = mkdtempSync(join(tmpdir(), 'nakshatra-zip-'));
  for (const name of ['one', 'two']) {
    const cwd = join(root, name);
    const git = (...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
    mkdirSync(cwd);
    git('init', '-q', '-b', 'main');
    writeFileSync(join(cwd, `${name}.txt`), 'line\n'.repeat(500));
    git('add', '-A');
    git('-c', 'user.name=Asha', '-c', 'user.email=a@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `Start ${name}`);
  }
});

after(() => rmSync(root, { recursive: true, force: true }));

test('finds and reads every repository in a zipped folder', async () => {
  const repositories = await findRepositories(await fromZip(zipOf(filesIn(root, 'code/'), { name: 'both.zip' })));
  assert.deepEqual(repositories.map(({ name }) => name).sort(), ['one', 'two']);
  for (const folder of repositories) {
    const { commits } = await (await openRepository(folder)).readHistory();
    assert.deepEqual(commits.map(({ subject, changes }) => [subject, changes[0].path]), [[`Start ${folder.name}`, `${folder.name}.txt`]]);
  }
});

test('reads a zip of the inside of a repository, named after the zip', async () => {
  const repositories = await findRepositories(await fromZip(zipOf(filesIn(join(root, 'one')), { name: 'inside.zip' })));
  assert.deepEqual(repositories.map(({ name }) => name), ['inside']);
});

test('reads uncompressed entries, and zips with a comment', async () => {
  const folder = await fromZip(zipOf([['a/b.txt', 'plain', false]], { name: 'stored.zip', comment: 'hello' }));
  assert.equal(new TextDecoder().decode(await folder.readFile('a/b.txt')), 'plain');
  assert.deepEqual(await folder.list('a'), [{ name: 'b.txt', isFolder: false }]);
  assert.equal(await folder.readFile('missing'), null);
});

test('says so when the file is not a zip', async () => {
  await assert.rejects(fromZip(Object.assign(new Blob(['not a zip at all, sorry about that']), { name: 'x.zip' })), /not a zip/);
});

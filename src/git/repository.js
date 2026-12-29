import { inflate } from './inflate.js';
import { parseCommit, parseLoose, parseTree } from './objects.js';
import { openIndex, openPack } from './pack.js';
import { joinRenames } from './renames.js';

const NO_ENTRIES = new Map();
const MAX_CACHED_TREES = 4000;

const text = (bytes) => new TextDecoder().decode(bytes).trim();

/**
 * Opens the repository in `folder`, which must offer:
 *   readFile(path) -> Promise<Uint8Array | null>
 *   list(path)     -> Promise<{ name, isFolder }[]>
 */
export async function openRepository(folder) {
  const packs = [];
  const loose = new Map();
  const trees = new Map();

  async function openPacks() {
    const files = await folder.list('.git/objects/pack');
    for (const { name } of files) {
      if (!name.endsWith('.idx')) continue;
      const stem = `.git/objects/pack/${name.slice(0, -4)}`;
      const [index, pack] = await Promise.all([folder.readFile(`${stem}.idx`), folder.readFile(`${stem}.pack`)]);
      if (index && pack) packs.push(openPack(pack, openIndex(index), readSync));
    }
  }

  function readPacked(id) {
    for (const pack of packs) {
      const object = pack.read(id);
      if (object) return object;
    }
    return null;
  }

  /** For delta bases, which Git keeps in the same pack or another one. */
  function readSync(id) {
    const object = readPacked(id) ?? loose.get(id);
    if (!object) throw new Error(`Object ${id.slice(0, 8)} is missing. Is this a partial clone?`);
    return object;
  }

  async function read(id) {
    const packed = readPacked(id);
    if (packed) return packed;
    const bytes = await folder.readFile(`.git/objects/${id.slice(0, 2)}/${id.slice(2)}`);
    if (!bytes) throw new Error(`Object ${id.slice(0, 8)} is missing. Is this a partial clone?`);
    return parseLoose(inflate(bytes));
  }

  async function readTree(id) {
    if (!id) return NO_ENTRIES;
    const known = trees.get(id);
    if (known) return known;
    const entries = parseTree((await read(id)).data);
    trees.set(id, entries);
    if (trees.size > MAX_CACHED_TREES) trees.delete(trees.keys().next().value);
    return entries;
  }

  /** Clones made without file contents, and submodules, have nothing to read here. */
  async function readBlob(id) {
    try {
      return (await read(id)).data;
    } catch {
      return null;
    }
  }

  async function resolveHead() {
    const head = text(await folder.readFile('.git/HEAD'));
    if (!head.startsWith('ref: ')) return { branch: 'detached', id: head };
    const ref = head.slice(5);
    const branch = ref.replace('refs/heads/', '');
    const direct = await folder.readFile(`.git/${ref}`);
    if (direct) return { branch, id: text(direct) };
    const packed = await folder.readFile('.git/packed-refs');
    const line = packed && text(packed).split('\n').find((row) => row.endsWith(` ${ref}`));
    if (!line) throw new Error(`The branch "${branch}" has no commits yet.`);
    return { branch, id: line.split(' ')[0] };
  }

  /** Every file that differs between two trees. Equal subtrees are skipped unread. */
  async function compareTrees(beforeId, afterId, prefix = '', changes = []) {
    if (beforeId === afterId) return changes;
    const [before, after] = await Promise.all([readTree(beforeId), readTree(afterId)]);
    for (const name of new Set([...before.keys(), ...after.keys()])) {
      const [old, now] = [before.get(name), after.get(name)];
      // Making a file executable changes its mode but not its content.
      if (old?.id === now?.id && old?.mode === now?.mode) continue;
      const path = prefix + name;
      if (old?.isTree || now?.isTree) {
        await compareTrees(old?.isTree ? old.id : '', now?.isTree ? now.id : '', `${path}/`, changes);
      }
      const [oldFile, newFile] = [old && !old.isTree ? old : null, now && !now.isTree ? now : null];
      if (oldFile || newFile) {
        const kind = !oldFile ? 'added' : !newFile ? 'deleted' : 'modified';
        changes.push({ path, kind, id: (newFile ?? oldFile).id });
      }
    }
    return changes;
  }

  await openPacks();
  const head = await resolveHead();
  if (head.id.length !== 40) throw new Error('This repository uses SHA-256 object names, which are not supported yet.');
  const shallow = new Set(text((await folder.readFile('.git/shallow')) ?? new Uint8Array()).split('\n'));

  /** Commits reachable from HEAD, newest first. */
  async function listCommits(limit) {
    const seen = new Set([head.id]);
    const waiting = [parseCommit(head.id, (await read(head.id)).data)];
    const commits = [];
    while (waiting.length && commits.length < limit) {
      let newest = 0;
      for (let i = 1; i < waiting.length; i += 1) if (waiting[i].time > waiting[newest].time) newest = i;
      const [commit] = waiting.splice(newest, 1);
      if (shallow.has(commit.id)) commit.parents = [];
      commits.push(commit);
      for (const parent of commit.parents) {
        if (seen.has(parent)) continue;
        seen.add(parent);
        waiting.push(parseCommit(parent, (await read(parent)).data));
      }
    }
    return { commits, truncated: waiting.length > 0 };
  }

  return {
    branch: head.branch,

    /**
     * The history, oldest first, each commit with the files it changed.
     * Merges are left out: their changes already appear in the merged commits.
     */
    async readHistory({ limit = 4000, onProgress = () => {} } = {}) {
      const { commits, truncated } = await listCommits(limit);
      const history = [];
      const treeOf = new Map(commits.map((commit) => [commit.id, commit.tree]));
      for (const [i, commit] of commits.entries()) {
        if (commit.parents.length < 2) {
          const [parent] = commit.parents;
          const parentTree = !parent ? '' : treeOf.get(parent) ?? parseCommit(parent, (await read(parent)).data).tree;
          const changes = await joinRenames(await compareTrees(parentTree, commit.tree), readBlob);
          history.push({ ...commit, changes });
        }
        if (i % 20 === 0) await onProgress(i, commits.length);
      }
      return { commits: history.reverse(), truncated };
    },
  };
}

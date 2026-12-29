import { nameOf } from '../paths.js';

/** Like Git, a file is taken to have moved when at least half of it is still the same. */
const MIN_SIMILARITY = 0.5;
/** Comparing is slow for big files and big reshuffles, so both are limited. */
const MAX_BYTES = 500_000;
const MAX_COMPARISONS = 1000;
/** With more pairs than this, only files that kept their name are considered. */
const MAX_PAIRS = 10_000;

const latin1 = new TextDecoder('latin1');

/**
 * Joins a file deleted in one place and added in another into one "moved" change:
 * { kind: 'moved', from, path, id }. Everything else is returned as it was.
 * `readBlob(id)` resolves to the bytes of a file, or null if they can't be read.
 */
export async function joinRenames(changes, readBlob) {
  const deleted = new Set(changes.filter((change) => change.kind === 'deleted'));
  const added = new Set(changes.filter((change) => change.kind === 'added'));
  if (!deleted.size || !added.size) return changes;

  const cameFrom = new Map();
  function join(before, after) {
    if (!deleted.has(before) || !added.has(after)) return;
    deleted.delete(before);
    added.delete(after);
    cameFrom.set(after, before);
  }

  for (const [before, after] of candidates(deleted, added)) if (before.id === after.id) join(before, after);
  const edited = await compareContents(candidates(deleted, added).slice(0, MAX_COMPARISONS), readBlob);
  for (const { before, after } of edited) join(before, after);

  const gone = new Set(cameFrom.values());
  return changes.filter((change) => !gone.has(change)).map((change) => (cameFrom.has(change)
    ? { kind: 'moved', from: cameFrom.get(change).path, path: change.path, id: change.id }
    : change));
}

/** Every deleted file with every added one, those that kept most of the end of their path first. */
function candidates(deleted, added) {
  const addedByName = Map.groupBy(added, ({ path }) => nameOf(path));
  const sameName = [...deleted]
    .flatMap((before) => (addedByName.get(nameOf(before.path)) ?? []).map((after) => [before, after]))
    .map((pair) => ({ pair, kept: sharedEnding(...pair) }))
    .sort((a, b) => b.kept - a.kept)
    .map(({ pair }) => pair);
  if (deleted.size * added.size > MAX_PAIRS) return sameName;
  const otherName = [...deleted].flatMap((before) => [...added]
    .filter((after) => nameOf(after.path) !== nameOf(before.path))
    .map((after) => [before, after]));
  return [...sameName, ...otherName];
}

/** How many folders and names two paths have in common, counted from the end. */
function sharedEnding(before, after) {
  const [old, now] = [before.path.split('/').reverse(), after.path.split('/').reverse()];
  const differs = old.findIndex((part, i) => part !== now[i]);
  return differs < 0 ? old.length : differs;
}

async function compareContents(pairs, readBlob) {
  const contents = new Map();
  async function contentOf({ id }) {
    if (!contents.has(id)) {
      const bytes = await readBlob(id);
      contents.set(id, bytes?.length && bytes.length <= MAX_BYTES ? countLines(bytes) : null);
    }
    return contents.get(id);
  }

  const alike = [];
  for (const [before, after] of pairs) {
    const [old, now] = [await contentOf(before), await contentOf(after)];
    const similarity = old && now ? similarityOf(old, now) : 0;
    if (similarity >= MIN_SIMILARITY) alike.push({ before, after, similarity });
  }
  return alike.sort((x, y) => y.similarity - x.similarity);
}

function countLines(bytes) {
  const lines = new Map();
  for (const line of latin1.decode(bytes).split('\n')) lines.set(line, (lines.get(line) ?? 0) + 1);
  return { size: bytes.length, lines };
}

/** The share of the larger file, in bytes, that both files have. */
function similarityOf(old, now) {
  let kept = 0;
  for (const [line, count] of old.lines) kept += (line.length + 1) * Math.min(count, now.lines.get(line) ?? 0);
  return kept / Math.max(old.size, now.size);
}

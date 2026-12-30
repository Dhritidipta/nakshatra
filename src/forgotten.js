/** Suggest a file when it changed in at least this share of the commits that touched one of yours. */
const MIN_CONFIDENCE = 0.6;
const MAX_SUGGESTIONS = 8;

/** What Git puts in front of a path: "M  ", "?? ", "modified:   ", "+++ b/", "rename to ". */
const PREFIXES = /^\s*(?:(?:modified|new file|deleted|renamed|both modified):\s+|rename (?:from|to) |(?:\+\+\+|---) [ab]\/|[MADRCTU?!]{1,2}\d*\s+)?/;

/**
 * The files a text names, one on each line. It can be a plain list, a whole diff,
 * or what `git status` prints. Lines that name no file of the project are skipped.
 */
export function filesNamedIn(text, atlas) {
  const living = new Map(atlas.files.filter((file) => file.died === null).map((file) => [file.path, file]));
  const named = new Set();
  for (const line of text.split('\n')) {
    // A moved file is written as "old -> new", or with a tab between the two.
    for (const part of line.replace(PREFIXES, '').split(/ -> |\t/)) {
      const file = living.get(part.trim().replace(/^"(.*)"$/, '$1').replaceAll('\\', '/').replace(/^\.\//, ''));
      if (file) named.add(file);
    }
  }
  return [...named];
}

/**
 * Files that usually change along with one of `changed` but are not among them,
 * surest first: { file, because, together, of }. It reads as "`file` changed in
 * `together` of the `of` commits that touched `because`".
 */
export function likelyForgotten(atlas, changed) {
  const given = new Set(changed);
  const best = new Map();
  for (const { a, b, together } of atlas.shared) {
    for (const [because, file] of [[a, b], [b, a]]) {
      if (!given.has(because) || given.has(file)) continue;
      const of = because.touches.length;
      const known = best.get(file);
      if (together / of >= MIN_CONFIDENCE && (!known || together / of > known.together / known.of)) {
        best.set(file, { file, because, together, of });
      }
    }
  }
  return [...best.values()]
    .sort((x, y) => y.together / y.of - x.together / x.of || y.together - x.together)
    .slice(0, MAX_SUGGESTIONS);
}

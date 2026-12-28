// Three ways to read a folder in the browser, behind one small interface:
//   readFile(path) -> Promise<Uint8Array | null>
//   list(path)     -> Promise<{ name, isFolder }[]>
import { readZip } from './zip.js';

/** Chrome and Edge: reads files one by one, only when asked. */
export function fromHandle(handle) {
  const folders = new Map([['', Promise.resolve(handle)]]);

  function find(path) {
    if (!folders.has(path)) {
      const slash = path.lastIndexOf('/');
      folders.set(path, find(path.slice(0, Math.max(slash, 0)))
        .then((parent) => parent?.getDirectoryHandle(path.slice(slash + 1)))
        .catch(ignoreMissing));
    }
    return folders.get(path);
  }

  return {
    name: handle.name,
    async readFile(path) {
      const slash = path.lastIndexOf('/');
      const parent = await find(path.slice(0, Math.max(slash, 0)));
      const file = await parent?.getFileHandle(path.slice(slash + 1)).catch(ignoreMissing);
      return file ? new Uint8Array(await (await file.getFile()).arrayBuffer()) : null;
    },
    async list(path) {
      const folder = await find(path);
      const entries = [];
      if (folder) {
        for await (const entry of folder.values()) entries.push({ name: entry.name, isFolder: entry.kind === 'directory' });
      }
      return entries;
    },
  };
}

function ignoreMissing(error) {
  if (error.name === 'NotFoundError' || error.name === 'TypeMismatchError') return null;
  throw error;
}

/** Browsers without that: a folder input hands over the whole list of files at once. */
export function fromFileList(files) {
  const readers = new Map();
  let name = '';
  for (const file of files) {
    const [top, ...rest] = file.webkitRelativePath.split('/');
    name = top;
    readers.set(rest.join('/'), async () => new Uint8Array(await file.arrayBuffer()));
  }
  return fromReaders(name, readers);
}

/** Phones, where a folder is hard to reach but a zip of it is not. */
export async function fromZip(file) {
  return fromReaders(file.name.replace(/\.zip$/i, ''), await readZip(file));
}

/** A folder made of a map from each file's path to a function that reads it. */
function fromReaders(name, readers) {
  const folders = new Map([['', new Map()]]);
  for (const path of readers.keys()) {
    const parts = path.split('/');
    parts.forEach((part, depth) => {
      const parent = parts.slice(0, depth).join('/');
      if (!folders.has(parent)) folders.set(parent, new Map());
      folders.get(parent).set(part, { name: part, isFolder: depth < parts.length - 1 });
    });
  }
  return {
    name,
    readFile: async (path) => readers.get(path)?.() ?? null,
    list: async (path) => [...(folders.get(path)?.values() ?? [])],
  };
}

/** The same folder, seen from one of its subfolders. */
export function within(folder, path) {
  return {
    name: path,
    readFile: (inner) => folder.readFile(`${path}/${inner}`),
    list: (inner) => folder.list(inner ? `${path}/${inner}` : path),
  };
}

/**
 * The repositories in a folder: the folder itself, or else its direct
 * subfolders, so that choosing the folder where you keep all your code works.
 * A folder that only wraps another one, as zips often have, is looked through.
 */
export async function findRepositories(folder) {
  if (await folder.readFile('.git/HEAD')) return [folder];
  const subfolders = (await folder.list('')).filter((entry) => entry.isFolder);
  const checked = await Promise.all(subfolders.map(async ({ name }) => {
    const inner = within(folder, name);
    return (await inner.readFile('.git/HEAD')) ? inner : null;
  }));
  const found = checked.filter(Boolean);
  if (!found.length && subfolders.length === 1) return findRepositories(within(folder, subfolders[0].name));
  return found;
}

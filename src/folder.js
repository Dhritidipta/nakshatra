// Two ways to read a folder in the browser, behind one small interface:
//   readFile(path) -> Promise<Uint8Array | null>
//   list(path)     -> Promise<{ name, isFolder }[]>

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

/** Every other browser: a folder input hands over the whole list of files at once. */
export function fromFileList(files) {
  const byPath = new Map();
  let name = '';
  for (const file of files) {
    const [top, ...rest] = file.webkitRelativePath.split('/');
    name = top;
    byPath.set(rest.join('/'), file);
  }
  return {
    name,
    async readFile(path) {
      const file = byPath.get(path);
      return file ? new Uint8Array(await file.arrayBuffer()) : null;
    },
    async list(path) {
      const prefix = path ? `${path}/` : '';
      const entries = new Map();
      for (const key of byPath.keys()) {
        if (!key.startsWith(prefix)) continue;
        const [head, ...rest] = key.slice(prefix.length).split('/');
        entries.set(head, { name: head, isFolder: rest.length > 0 });
      }
      return [...entries.values()];
    },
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
 */
export async function findRepositories(folder) {
  if (await folder.readFile('.git/HEAD')) return [folder];
  const subfolders = (await folder.list('')).filter((entry) => entry.isFolder);
  const checked = await Promise.all(subfolders.map(async ({ name }) => {
    const inner = within(folder, name);
    return (await inner.readFile('.git/HEAD')) ? inner : null;
  }));
  return checked.filter(Boolean);
}

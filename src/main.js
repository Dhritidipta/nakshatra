import { buildAtlas, nameOf, partnersOf } from './atlas.js';
import { layOut } from './chart/layout.js';
import { renderPoster } from './chart/poster.js';
import { createChartView } from './chart/view.js';
import { findFindings } from './findings.js';
import { findRepositories, fromFileList, fromHandle, fromZip } from './folder.js';
import { openRepository } from './git/repository.js';
import { createSample } from './sample.js';

const COMMIT_LIMIT = 4000;
const MAX_MATCHES = 8;
const TABLE_ROWS = 50;

const $ = (id) => document.getElementById(id);
const current = { atlas: null, sky: null, title: '', summary: '' };

const chart = createChartView($('chart'), {
  onPick: (file) => (file ? showFile(file) : clearChoice()),
  onHover: showTip,
  onReplayEnd: () => { $('replay').textContent = 'Replay history'; },
});

/** Builds an element. Text is always set as text, because file names can contain anything. */
function make(tag, { text, ...properties } = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  if (text !== undefined) element.textContent = text;
  element.append(...children);
  return element;
}

const plural = (count, word) => `${count.toLocaleString('en-IN')} ${word}${count === 1 ? '' : 's'}`;
const day = (seconds) => new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function span({ from, to }) {
  return day(from) === day(to) ? day(from) : `${day(from)} to ${day(to)}`;
}

function show(commits, { title, kind, note = '' }) {
  const atlas = buildAtlas(commits);
  const sky = layOut(atlas);
  const alive = atlas.files.filter((file) => file.died === null).length;
  Object.assign(current, {
    atlas, sky, title,
    summary: `${plural(alive, 'file')}, ${plural(commits.length, 'commit')}, ${plural(atlas.people.length, 'person').replace('persons', 'people')}`,
  });
  $('kind').textContent = kind;
  $('title').textContent = title;
  $('summary').textContent = `${current.summary}. ${span(atlas)}.${note}${
    sky.omitted ? ` The ${sky.stars.length} busiest files are on the chart.` : ''}`;
  document.title = `${title} · Nakshatra`;
  $('search').value = '';
  $('matches').replaceChildren();
  chart.show(atlas, sky);
  clearChoice();
  showFindings();
  $('table').replaceChildren(...busiest().slice(0, TABLE_ROWS).map((file) => make('tr', {},
    make('td', { text: file.path }),
    make('td', { text: file.touches.length }),
    make('td', { text: file.authors.size }))));
}

const busiest = () => current.atlas.files
  .filter((file) => file.died === null)
  .sort((a, b) => b.touches.length - a.touches.length);

function showFindings() {
  $('findings').replaceChildren(...findFindings(current.atlas).map(({ title, text, files }) => {
    const parts = [make('strong', { text: title }), make('span', { text })];
    if (!files.length) return make('div', { className: 'finding' }, ...parts);
    const button = make('button', { type: 'button', className: 'finding' }, ...parts);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      const wasPressed = button.getAttribute('aria-pressed') === 'true';
      clearChoice();
      if (wasPressed) return;
      button.setAttribute('aria-pressed', 'true');
      chart.choose(files);
    });
    return button;
  }));
}

function clearChoice() {
  chart.choose(null);
  $('detail').hidden = true;
  for (const button of $('findings').querySelectorAll('[aria-pressed]')) button.setAttribute('aria-pressed', 'false');
}

function fileButton(file) {
  const button = make('button', { type: 'button', text: file.path });
  button.addEventListener('click', () => showFile(file));
  return button;
}

function showFile(file) {
  clearChoice();
  const { atlas } = current;
  const partners = partnersOf(atlas, file);
  chart.choose([file, ...partners.map((partner) => partner.other)]);
  const names = [...file.authors.keys()].map((email) => atlas.people.find((person) => person.email === email).name);
  const first = atlas.commits[file.touches[0]].time;
  const last = atlas.commits[file.touches.at(-1)].time;
  const close = make('button', { type: 'button', className: 'close', text: 'Show the whole sky' });
  close.addEventListener('click', clearChoice);
  $('detail').replaceChildren(
    make('h2', { text: file.path }),
    make('p', { text: `${plural(file.touches.length, 'commit')}, first on ${day(first)} and ${file.died === null ? `last on ${day(last)}` : `deleted on ${day(last)}`}, by ${names.join(', ')}.` }),
    partners.length
      ? make('p', { text: 'Changes together with' })
      : make('p', { text: 'It has no steady companions. It usually changes alone.' }),
    make('ul', {}, ...partners.map(({ other, together, strength }) => make('li', {},
      fileButton(other),
      make('span', { text: `${Math.round(strength * 100)}% of ${Math.round(together / strength)}` })))),
    close,
  );
  $('detail').hidden = false;
  $('detail').scrollIntoView({ block: 'nearest' });
}

function showTip(file, event) {
  const tip = $('tip');
  tip.hidden = !file;
  if (!file) return;
  tip.textContent = `${file.path} · ${plural(file.touches.length, 'commit')}${file.died === null ? '' : ' · deleted'}`;
  const bounds = $('chart').getBoundingClientRect();
  const x = event.clientX - bounds.left;
  tip.style.left = `${Math.max(8, Math.min(x + 14, bounds.width - tip.offsetWidth - 8))}px`;
  tip.style.top = `${event.clientY - bounds.top + 18}px`;
}

function search() {
  const wanted = $('search').value.trim().toLowerCase();
  const found = wanted ? busiest().filter((file) => file.path.toLowerCase().includes(wanted)) : [];
  $('matches').replaceChildren(...found.slice(0, MAX_MATCHES).map((file) => make('li', {}, fileButton(file))));
  if (wanted && !found.length) $('matches').append(make('li', { text: 'No file has that in its path.' }));
  chart.choose(found);
}

function say(message, { problem = false } = {}) {
  $('status').textContent = message;
  $('status').classList.toggle('problem', problem);
}

async function pickFolder() {
  if (!window.showDirectoryPicker) {
    $('fallback').click();
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ id: 'repository', mode: 'read' });
    await openFolder(fromHandle(handle));
  } catch (error) {
    // Previews and some phones have the picker but refuse to open it.
    if (error.name === 'SecurityError') $('fallback').click();
    else if (error.name !== 'AbortError') say(error.message, { problem: true });
  }
}

async function openZip(file) {
  say(`Opening ${file.name}…`);
  try {
    await openFolder(await fromZip(file));
  } catch (error) {
    say(error.message, { problem: true });
  }
}

/** A folder or a zip dropped anywhere on the page. */
async function openDropped(event) {
  event.preventDefault();
  const [item] = event.dataTransfer.items;
  if (item?.kind !== 'file') return;
  const file = item.getAsFile();
  const handle = await item.getAsFileSystemHandle?.();
  if (handle?.kind === 'directory') await openFolder(fromHandle(handle));
  else if (/\.zip$/i.test(file?.name)) await openZip(file);
  else say('Drop a folder or a zip file.', { problem: true });
}

async function openFolder(folder) {
  $('choices').hidden = true;
  say('Looking for Git repositories…');
  const repositories = await findRepositories(folder);
  if (repositories.length === 1) {
    await chartRepository(repositories[0]);
  } else if (repositories.length === 0) {
    say(`"${folder.name}" is not a Git repository, and neither are the folders in it. Choose the folder that contains ".git", which can be hidden.`, { problem: true });
  } else {
    say(`Found ${repositories.length} repositories. Which one?`);
    $('choices').replaceChildren(...repositories.map((repository) => {
      const button = make('button', { type: 'button', text: repository.name });
      button.addEventListener('click', () => chartRepository(repository));
      return button;
    }));
    $('choices').hidden = false;
  }
}

async function chartRepository(folder) {
  $('open').disabled = true;
  try {
    say(`Opening ${folder.name}…`);
    const repository = await openRepository(folder);
    const { commits, truncated } = await repository.readHistory({
      limit: COMMIT_LIMIT,
      onProgress: async (done, total) => {
        say(`Reading ${folder.name}: ${done.toLocaleString('en-IN')} of ${plural(total, 'commit')}`);
        await new Promise((resolve) => { setTimeout(resolve); });
      },
    });
    const withFiles = commits.filter((commit) => commit.changes.length);
    if (!withFiles.length) throw new Error('This repository has no commits with files in them yet.');
    show(withFiles, {
      title: folder.name,
      kind: `Branch ${repository.branch}`,
      note: truncated ? ` Only the newest ${COMMIT_LIMIT.toLocaleString('en-IN')} commits are charted.` : '',
    });
    say('');
    // On a phone the chart is above the button that was just pressed.
    $('chart').scrollIntoView({ block: 'nearest' });
  } catch (error) {
    say(`Could not read ${folder.name}. ${error.message}`, { problem: true });
  } finally {
    $('open').disabled = false;
  }
}

function toggleReplay() {
  if (chart.isReplaying) {
    chart.stopReplay();
    return;
  }
  clearChoice();
  say('');
  $('replay').textContent = 'Skip to today';
  chart.replay();
}

async function savePoster() {
  const blob = await renderPoster(current.atlas, current.sky, current);
  const link = make('a', { href: URL.createObjectURL(blob), download: `${current.title} sky.png` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  say('Saved the poster to your downloads.');
}

$('open').addEventListener('click', pickFolder);
$('fallback').addEventListener('change', () => {
  if ($('fallback').files.length) openFolder(fromFileList($('fallback').files));
});
$('open-zip').addEventListener('click', () => $('zip').click());
$('zip').addEventListener('change', () => {
  const [file] = $('zip').files;
  // Cleared so that choosing the same file again still counts as a change.
  if (file) openZip(file).finally(() => { $('zip').value = ''; });
});
document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', openDropped);
$('replay').addEventListener('click', toggleReplay);
$('poster').addEventListener('click', savePoster);
$('search').addEventListener('input', search);
$('zoom-in').addEventListener('click', () => chart.zoomBy(1.6));
$('zoom-out').addEventListener('click', () => chart.zoomBy(1 / 1.6));

show(createSample(), { title: 'Dabba Dash', kind: 'Sample sky, from an invented app' });
// Canvas text needs the fonts, which finish loading after the first paint.
document.fonts.load('italic 20px "IM Fell DW Pica"')
  .then(() => Promise.all([document.fonts.load('20px "IM Fell DW Pica"'), document.fonts.load('12px "Spline Sans Mono"')]))
  .then(chart.redraw);

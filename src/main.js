import { buildAtlas, partnersOf } from './atlas.js';
import { layOut } from './chart/layout.js';
import { renderPoster } from './chart/poster.js';
import { createChartView } from './chart/view.js';
import { describeFile, describeForgotten, describePerson } from './details.js';
import { day, make, makeButton, plural } from './dom.js';
import { findFindings } from './findings.js';
import { findRepositories, fromFileList, fromHandle, fromZip } from './folder.js';
import { openRepository } from './git/repository.js';
import { filesNamedIn, likelyForgotten } from './forgotten.js';
import { filesKnownBy } from './people.js';
import { commitsWithin, PERIODS, periodsFor } from './period.js';
import { createSample } from './sample.js';

const COMMIT_LIMIT = 4000;
const MAX_MATCHES = 8;
const TABLE_ROWS = 50;
const MAX_PEOPLE = 30;

const $ = (id) => document.getElementById(id);
const current = { history: null, atlas: null, sky: null, title: '', summary: '' };

const chart = createChartView($('chart'), {
  onPick: (file) => (file ? showFile(file) : clearChoice()),
  onHover: showTip,
  onReplayEnd: () => { $('replay').textContent = 'Replay history'; },
});

function span({ from, to }) {
  return day(from) === day(to) ? day(from) : `${day(from)} to ${day(to)}`;
}

/** Starts on a new project. `isTruncated` says that its oldest commits were left out. */
function show(commits, { title, kind, isTruncated = false }) {
  current.history = { commits, isTruncated };
  current.title = title;
  $('kind').textContent = kind;
  $('title').textContent = title;
  document.title = `${title} · Nakshatra`;
  const periods = periodsFor(commits);
  $('period').replaceChildren(...periods.map(({ id, name }) => make('option', { value: id, text: name })));
  $('period').parentElement.hidden = periods.length < 2;
  chartPeriod();
}

/** Charts the chosen part of the history. */
function chartPeriod() {
  const { commits: all, isTruncated } = current.history;
  const period = PERIODS.find(({ id }) => id === $('period').value);
  const commits = commitsWithin(all, period);
  const isWhole = commits.length === all.length;
  const atlas = buildAtlas(commits, { isWhole: isWhole && !isTruncated });
  const sky = layOut(atlas);
  const alive = atlas.files.filter((file) => file.died === null).length;
  const summary = `${plural(alive, 'file')}, ${plural(commits.length, 'commit')}, ${plural(atlas.people.length, 'person').replace('persons', 'people')}`;
  Object.assign(current, { atlas, sky, summary });
  $('summary').textContent = [
    `${summary}.`,
    `${span(atlas)}.`,
    isWhole && isTruncated && `Only the newest ${COMMIT_LIMIT.toLocaleString('en-IN')} commits are charted.`,
    !isWhole && 'Files that did not change in this time are not on the chart.',
    sky.omitted && `The ${sky.stars.length} busiest files are on the chart.`,
  ].filter(Boolean).join(' ');
  $('search').value = '';
  $('matches').replaceChildren();
  $('changed').value = '';
  $('verdict').textContent = '';
  $('forgotten').replaceChildren();
  chart.show(atlas, sky);
  clearChoice();
  showFindings();
  showPeople();
  $('table').replaceChildren(...busiest().slice(0, TABLE_ROWS).map((file) => make('tr', {},
    make('td', { text: file.path }),
    make('td', { text: file.touches.length }),
    make('td', { text: file.authors.size }))));
}

function showPeople() {
  const { atlas } = current;
  $('people').replaceChildren(...atlas.people.slice(0, MAX_PEOPLE).map((person) => make('li', {},
    makeButton(person.name, () => showPerson(person)),
    make('span', { text: plural(person.commits, 'commit') }))));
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

function showFile(file) {
  const partners = partnersOf(current.atlas, file).map(({ other }) => other);
  showDetail([file, ...partners], describeFile(current.atlas, file, showFile));
}

function showPerson(person) {
  showDetail(filesKnownBy(current.atlas, person), describePerson(current.atlas, person, showFile));
}

/** Picks out some files on the chart and says something about them beside it. */
function showDetail(files, elements) {
  clearChoice();
  chart.choose(files);
  $('detail').replaceChildren(...elements, makeButton('Show the whole sky', clearChoice, { className: 'close' }));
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
  $('matches').replaceChildren(...found.slice(0, MAX_MATCHES).map((file) => make('li', {}, makeButton(file.path, () => showFile(file)))));
  if (wanted && !found.length) $('matches').append(make('li', { text: 'No file has that in its path.' }));
  chart.choose(found);
}

/** Compares what is about to be committed with what usually changes together. */
function checkForForgotten() {
  const text = $('changed').value;
  const changed = filesNamedIn(text, current.atlas);
  const suggestions = likelyForgotten(current.atlas, changed);
  $('forgotten').replaceChildren(...describeForgotten(suggestions, showFile));
  $('verdict').textContent = !text.trim() ? ''
    : !changed.length ? 'None of these lines is a file on this chart.'
      : `${plural(changed.length, 'file')} recognised. ${suggestions.length ? 'Worth a look before you commit:' : 'Nothing seems to be missing.'}`;
  clearChoice();
  chart.choose(changed.length ? [...changed, ...suggestions.map(({ file }) => file)] : null);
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
    $('choices').replaceChildren(...repositories.map((repository) => (
      makeButton(repository.name, () => chartRepository(repository)))));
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
      isTruncated: truncated,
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
$('period').addEventListener('change', chartPeriod);
$('changed').addEventListener('input', checkForForgotten);
$('zoom-in').addEventListener('click', () => chart.zoomBy(1.6));
$('zoom-out').addEventListener('click', () => chart.zoomBy(1 / 1.6));

show(createSample(), { title: 'Dabba Dash', kind: 'Sample sky, from an invented app' });
// Canvas text needs the fonts, which finish loading after the first paint.
document.fonts.load('italic 20px "IM Fell DW Pica"')
  .then(() => Promise.all([document.fonts.load('20px "IM Fell DW Pica"'), document.fonts.load('12px "Spline Sans Mono"')]))
  .then(chart.redraw);

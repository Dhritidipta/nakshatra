import { nameOf } from '../atlas.js';
import { calendarMarks } from './calendar.js';

export const INK = '#eef4f7';
export const FAINT = '#7fa6c4';
export const PAPER = '#123f6b';
export const DISC = '#0c3158';
export const FLARE = '#ffcf5c';
const RIM_BUCKETS = 300;
const DISC_SHARE = 0.4;

/** Pixels from chart units, for a square of the given size. */
export function project(size, view) {
  const unit = size * DISC_SHARE;
  return {
    unit,
    x: (x) => size / 2 + (x * unit + view.x) * view.zoom,
    y: (y) => size / 2 + (y * unit + view.y) * view.zoom,
  };
}

/** Radius of a star in pixels at zoom 1. Brightness is logarithmic, as in the real sky, and a crowded one has smaller stars. */
export function magnitude(touches, busiest, size, crowd) {
  const share = Math.log(1 + touches) / Math.log(1 + Math.max(busiest, 6));
  const room = Math.max(0.5, Math.min(1, Math.sqrt(160 / crowd)));
  return (size / 900) * room * (1 + 7.5 * share ** 2.2);
}

/**
 * Draws the whole chart.
 * `moment` is a commit index: only what had happened by then is shown.
 * `chosen` is a Set of files to pick out, or null.
 */
export function drawChart(paint, size, atlas, sky, { view, moment, chosen }) {
  const at = project(size, view);
  paint.save();
  drawRim(paint, size, atlas, moment);

  paint.beginPath();
  paint.arc(size / 2, size / 2, at.unit, 0, Math.PI * 2);
  paint.fillStyle = DISC;
  paint.fill();
  paint.clip();
  drawGraticule(paint, at, view);
  const busiest = Math.max(...atlas.files.map((file) => file.touches.length));
  const shown = sky.stars.map((star) => describe(star, moment, busiest, size, sky.stars.length)).filter(Boolean);
  const shownFiles = new Set(shown.map(({ star }) => star.file));
  const isShown = ({ from, to }) => shownFiles.has(from.file) && shownFiles.has(to.file);
  drawBridges(paint, at, size, sky.bridges.filter(isShown), chosen);
  drawLines(paint, at, size, sky.lines.filter(isShown), chosen);
  drawStars(paint, at, view, size, shown, chosen);
  drawLabels(paint, at, view, size, sky, shown, chosen);
  paint.restore();
}

function describe(star, moment, busiest, size, crowd) {
  const { file } = star;
  if (file.born > moment) return null;
  const isDead = file.died !== null && file.died <= moment;
  let touches = 0;
  while (touches < file.touches.length && file.touches[touches] <= moment) touches += 1;
  const last = file.touches[touches - 1];
  return { star, isDead, touches, last, moment, radius: magnitude(touches, busiest, size, crowd) };
}

function drawGraticule(paint, at, view) {
  paint.strokeStyle = FAINT;
  paint.lineWidth = 0.6;
  paint.globalAlpha = 0.28;
  for (const ring of [0.25, 0.5, 0.75]) {
    paint.beginPath();
    paint.arc(at.x(0), at.y(0), ring * at.unit * view.zoom, 0, Math.PI * 2);
    paint.stroke();
  }
  for (let hour = 0; hour < 24; hour += 1) {
    const angle = (hour / 24) * Math.PI * 2;
    const inner = hour % 6 ? 0.25 : 0;
    paint.beginPath();
    paint.moveTo(at.x(Math.cos(angle) * inner), at.y(Math.sin(angle) * inner));
    paint.lineTo(at.x(Math.cos(angle) * 3), at.y(Math.sin(angle) * 3));
    paint.stroke();
  }
  paint.globalAlpha = 1;
}

function drawLines(paint, at, size, lines, chosen) {
  for (const { from, to, pair } of lines) {
    const isChosen = chosen?.has(from.file) && chosen.has(to.file);
    paint.globalAlpha = isChosen ? 1 : chosen ? 0.16 : 0.35 + pair.strength * 0.5;
    paint.strokeStyle = isChosen ? FLARE : INK;
    paint.lineWidth = (size / 900) * (isChosen ? 1.8 : 0.9);
    paint.beginPath();
    paint.moveTo(at.x(from.x), at.y(from.y));
    paint.lineTo(at.x(to.x), at.y(to.y));
    paint.stroke();
  }
  paint.globalAlpha = 1;
}

/** Ties between folders bow towards the centre, dashed, so they never read as part of a figure. */
function drawBridges(paint, at, size, bridges, chosen) {
  paint.save();
  paint.setLineDash([size / 180, size / 130]);
  for (const { from, to } of bridges) {
    const isChosen = chosen?.has(from.file) && chosen.has(to.file);
    paint.globalAlpha = isChosen ? 1 : chosen ? 0.15 : 0.6;
    paint.strokeStyle = isChosen ? FLARE : FAINT;
    paint.lineWidth = (size / 900) * (isChosen ? 1.8 : 1);
    paint.beginPath();
    paint.moveTo(at.x(from.x), at.y(from.y));
    paint.quadraticCurveTo(at.x((from.x + to.x) * 0.36), at.y((from.y + to.y) * 0.36), at.x(to.x), at.y(to.y));
    paint.stroke();
  }
  paint.restore();
}

function drawStars(paint, at, view, size, shown, chosen) {
  const swell = Math.sqrt(view.zoom);
  for (const { star, isDead, radius, last, moment } of shown) {
    const x = at.x(star.x);
    const y = at.y(star.y);
    const r = radius * swell;
    const isChosen = chosen?.has(star.file);
    const age = moment - last;
    const heat = Number.isFinite(moment) ? Math.max(0, 1 - age / 5) : 0;
    paint.globalAlpha = chosen && !isChosen ? 0.35 : 1;
    if (isDead) {
      drawGhost(paint, x, y, r, size);
    } else {
      // A gap in the paper colour keeps lines from running into the star.
      paint.fillStyle = DISC;
      paint.beginPath();
      paint.arc(x, y, r + size / 450, 0, Math.PI * 2);
      paint.fill();
      if (heat > 0) {
        paint.globalAlpha = heat * 0.45;
        paint.fillStyle = FLARE;
        paint.beginPath();
        paint.arc(x, y, r * (1.6 + heat * 2.4), 0, Math.PI * 2);
        paint.fill();
        paint.globalAlpha = 1;
      }
      paint.fillStyle = isChosen || heat > 0.3 ? FLARE : INK;
      drawStarShape(paint, x, y, r, size);
    }
  }
  paint.globalAlpha = 1;
}

/** Printed charts give brighter stars more points; the faintest are plain dots. */
function drawStarShape(paint, x, y, r, size) {
  const relative = r / (size / 900);
  const points = relative > 6 ? 8 : relative > 4 ? 6 : relative > 2.6 ? 5 : 0;
  paint.beginPath();
  if (!points) {
    paint.arc(x, y, r, 0, Math.PI * 2);
  } else {
    for (let i = 0; i < points * 2; i += 1) {
      const reach = i % 2 ? r * 0.52 : r * 1.35;
      const angle = (i * Math.PI) / points - Math.PI / 2;
      paint.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
    }
    paint.closePath();
  }
  paint.fill();
}

function drawGhost(paint, x, y, r, size) {
  const reach = Math.min(r, (size / 900) * 2.6);
  paint.globalAlpha *= 0.4;
  paint.strokeStyle = FAINT;
  paint.lineWidth = size / 1100;
  paint.beginPath();
  paint.arc(x, y, reach, 0, Math.PI * 2);
  paint.stroke();
}

function drawLabels(paint, at, view, size, sky, shown, chosen) {
  const taken = [];
  const scale = size / 900;
  const visible = new Set(shown.map(({ star }) => star.file));

  function place(text, x, y, height, font, colour, { required = false, centred = false } = {}) {
    paint.font = font;
    const width = paint.measureText(text).width;
    const left = centred ? x - width / 2 : x;
    const box = { left, right: left + width, top: y - height, bottom: y + height * 0.3 };
    const collides = taken.some((other) => box.left < other.right && box.right > other.left
      && box.top < other.bottom && box.bottom > other.top);
    if (collides && !required) return;
    taken.push(box);
    paint.lineWidth = 4 * scale;
    paint.lineJoin = 'round';
    paint.strokeStyle = DISC;
    paint.strokeText(text, left, y);
    paint.fillStyle = colour;
    paint.fillText(text, left, y);
  }

  const mono = `${11.5 * scale}px "Spline Sans Mono", monospace`;
  const italic = (px) => `italic ${px * scale}px "IM Fell DW Pica", Georgia, serif`;
  const labelStar = ({ star, radius }, colour, required) => place(
    nameOf(star.file.path),
    at.x(star.x) + radius * Math.sqrt(view.zoom) * 1.35 + 4 * scale,
    at.y(star.y) + 4 * scale, 11 * scale, mono, colour, { required },
  );

  const byBrightness = shown.filter(({ isDead }) => !isDead).sort((a, b) => b.radius - a.radius);
  if (chosen) {
    byBrightness.filter(({ star }) => chosen.has(star.file)).slice(0, 24)
      .forEach((item, i) => labelStar(item, FLARE, i < 3));
  }
  for (const constellation of sky.constellations) {
    if (!constellation.files.some((file) => visible.has(file))) continue;
    const px = Math.min(30, 15 + constellation.radius * 45);
    const y = at.y(constellation.y - constellation.radius * 0.86);
    place(constellation.name, at.x(constellation.x), y, px * scale, italic(px), FAINT, { centred: true });
  }
  if (!chosen) {
    const count = Math.round(12 * view.zoom ** 2);
    for (const item of byBrightness.slice(0, count)) labelStar(item, INK, false);
  }
}

/** The rim is the calendar: one turn from the first commit to the last, clockwise from the top. */
function drawRim(paint, size, atlas, moment) {
  const unit = size * DISC_SHARE;
  const span = Math.max(1, atlas.to - atlas.from);
  const angleAt = (time) => ((time - atlas.from) / span) * Math.PI * 1.94 - Math.PI / 2;
  const centre = size / 2;
  const point = (angle, radius) => [centre + Math.cos(angle) * radius, centre + Math.sin(angle) * radius];

  const buckets = Array(RIM_BUCKETS).fill(0);
  const past = Array(RIM_BUCKETS).fill(0);
  atlas.commits.forEach(({ time }, i) => {
    const bucket = Math.min(RIM_BUCKETS - 1, Math.floor(((time - atlas.from) / span) * RIM_BUCKETS));
    buckets[bucket] += 1;
    if (i <= moment) past[bucket] += 1;
  });
  const tallest = Math.max(...buckets);

  paint.lineWidth = size / 900;
  paint.strokeStyle = INK;
  for (const radius of [1, 1.012]) {
    paint.beginPath();
    paint.arc(centre, centre, unit * radius, 0, Math.PI * 2);
    paint.stroke();
  }
  paint.lineWidth = (size / 900) * 2.2;
  buckets.forEach((count, i) => {
    if (!count) return;
    const angle = angleAt(atlas.from + ((i + 0.5) / RIM_BUCKETS) * span);
    paint.globalAlpha = past[i] ? 1 : 0.25;
    paint.beginPath();
    paint.moveTo(...point(angle, unit * 1.02));
    paint.lineTo(...point(angle, unit * (1.028 + 0.075 * Math.sqrt(count / tallest))));
    paint.stroke();
  });
  paint.globalAlpha = 1;

  drawDates(paint, size, unit, atlas, angleAt, point);
  if (Number.isFinite(moment)) {
    const { time } = atlas.commits[Math.min(Math.floor(moment), atlas.commits.length - 1)];
    paint.strokeStyle = FLARE;
    paint.lineWidth = (size / 900) * 2;
    paint.beginPath();
    paint.moveTo(...point(angleAt(time), unit));
    paint.lineTo(...point(angleAt(time), unit * 1.14));
    paint.stroke();
  }
}

/** Date labels run along the rim, turned to stay upright in the lower half. */
function drawDates(paint, size, unit, atlas, angleAt, point) {
  paint.font = `${13.5 * (size / 900)}px "IM Fell DW Pica", Georgia, serif`;
  paint.fillStyle = INK;
  paint.textAlign = 'center';
  paint.textBaseline = 'middle';
  for (const { time, text } of calendarMarks(atlas.from, atlas.to)) {
    const angle = angleAt(time);
    const isLower = Math.sin(angle) > 0.2;
    paint.save();
    paint.translate(...point(angle, unit * 1.165));
    paint.rotate(angle + (isLower ? -Math.PI / 2 : Math.PI / 2));
    paint.fillText(text, 0, 0);
    paint.restore();
  }
  paint.textAlign = 'left';
  paint.textBaseline = 'alphabetic';
}

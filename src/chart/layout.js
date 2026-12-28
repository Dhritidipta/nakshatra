import { folderOf } from '../atlas.js';

const MAX_STARS = 900;
const MAX_CONSTELLATIONS = 16;
const MAX_BRIDGES = 12;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const SETTLE_STEPS = 140;

/**
 * Splits files into constellations by folder. Starts at the top level and opens
 * up the biggest folder until the sky is evenly filled.
 */
export function groupByFolder(files) {
  let groups = [{ prefix: '', depth: 0, files }];
  for (;;) {
    const candidates = groups
      .map((group) => ({ group, parts: split(group) }))
      .filter(({ group, parts }) => parts.length > 1
        ? group.files.length > Math.max(8, files.length * 0.16) && groups.length + parts.length - 1 <= MAX_CONSTELLATIONS
        : parts[0].prefix !== group.prefix);
    if (!candidates.length) break;
    candidates.sort((a, b) => b.group.files.length - a.group.files.length);
    const [{ group, parts }] = candidates;
    groups = groups.filter((other) => other !== group).concat(parts);
  }
  return groups.sort((a, b) => b.files.length - a.files.length || a.prefix.localeCompare(b.prefix));
}

function split({ prefix, files }) {
  const parts = new Map();
  for (const file of files) {
    const rest = folderOf(file.path).slice(prefix ? prefix.length + 1 : 0);
    const [head] = rest.split('/');
    const key = head ? (prefix ? `${prefix}/${head}` : head) : prefix;
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key).push(file);
  }
  return [...parts].map(([key, members]) => ({ prefix: key, files: members }));
}

/** Places every star inside a circle of radius 1. The same history always gives the same sky. */
export function layOut(atlas) {
  const chosen = [...atlas.files]
    .sort((a, b) => (a.died !== null) - (b.died !== null) || b.touches.length - a.touches.length)
    .slice(0, MAX_STARS);
  const groups = groupByFolder(chosen);
  const starOf = new Map();
  const constellations = packCircles(groups.map((group) => 0.6 + Math.sqrt(group.files.length)))
    .map((circle, i) => ({ ...circle, name: groups[i].prefix || 'root', files: groups[i].files }));

  for (const constellation of constellations) {
    const inside = new Set(constellation.files);
    const links = atlas.pairs.filter(({ a, b }) => inside.has(a) && inside.has(b));
    for (const star of settle(constellation, links)) starOf.set(star.file, star);
  }
  return {
    constellations,
    stars: [...starOf.values()],
    starOf,
    ...drawnLines(atlas.pairs, constellations, starOf),
    omitted: atlas.files.length - chosen.length,
  };
}

/** Puts circles as close to the centre as they fit, biggest first, and scales the lot to fit. */
export function packCircles(radii) {
  const placed = [];
  for (const radius of radii) {
    for (let step = 0; ; step += 1) {
      const distance = 0.22 * Math.sqrt(step) * (placed.length ? 1 : 0);
      const angle = step * GOLDEN_ANGLE;
      const spot = { x: distance * Math.cos(angle), y: distance * Math.sin(angle), radius };
      if (placed.every((other) => Math.hypot(other.x - spot.x, other.y - spot.y) >= other.radius + radius)) {
        placed.push(spot);
        break;
      }
    }
  }
  const reach = Math.max(...placed.map((c) => Math.hypot(c.x, c.y) + c.radius));
  return placed.map(({ x, y, radius }) => ({ x: x / reach, y: y / reach, radius: radius / reach }));
}

/** Coupled stars pull together, all stars push apart, and the group stays in its circle. */
function settle({ x, y, radius, files }, links) {
  const room = radius * 0.8;
  const spacing = room / Math.sqrt(files.length);
  const stars = files.map((file, i) => {
    const distance = room * Math.sqrt((i + 0.35) / files.length);
    const angle = i * GOLDEN_ANGLE + x * 40;
    return { file, x: distance * Math.cos(angle), y: distance * Math.sin(angle) };
  });
  const starOf = new Map(stars.map((star) => [star.file, star]));
  for (let step = 0; step < SETTLE_STEPS; step += 1) {
    const heat = 0.25 * (1 - step / SETTLE_STEPS);
    for (let i = 0; i < stars.length; i += 1) {
      for (let j = i + 1; j < stars.length; j += 1) {
        const dx = stars[i].x - stars[j].x;
        const dy = stars[i].y - stars[j].y;
        const distance = Math.hypot(dx, dy) || 1e-6;
        if (distance > spacing * 1.7) continue;
        const push = ((spacing * 1.7 - distance) / distance) * heat;
        stars[i].x += dx * push;
        stars[i].y += dy * push;
        stars[j].x -= dx * push;
        stars[j].y -= dy * push;
      }
    }
    for (const { a, b, strength } of links) {
      const [p, q] = [starOf.get(a), starOf.get(b)];
      const pull = heat * 0.35 * strength;
      const [dx, dy] = [q.x - p.x, q.y - p.y];
      p.x += dx * pull;
      p.y += dy * pull;
      q.x -= dx * pull;
      q.y -= dy * pull;
    }
    for (const star of stars) {
      const distance = Math.hypot(star.x, star.y);
      if (distance > room) {
        star.x *= room / distance;
        star.y *= room / distance;
      }
    }
  }
  return stars.map((star) => ({ file: star.file, x: star.x + x, y: star.y + y }));
}

/** `lines` form the figures; `bridges` are the few strongest ties between figures. */
function drawnLines(pairs, constellations, starOf) {
  const home = new Map(constellations.flatMap((c) => c.files.map((file) => [file, c])));
  const charted = pairs.filter(({ a, b }) => starOf.has(a) && starOf.has(b));
  const isInside = ({ a, b }) => home.get(a) === home.get(b);
  const across = charted.filter((pair) => !isInside(pair))
    .sort((x, y) => y.together * y.strength - x.together * x.strength);
  return {
    lines: spanningLines(charted.filter(isInside), starOf),
    bridges: across.slice(0, MAX_BRIDGES).map((pair) => ({ from: starOf.get(pair.a), to: starOf.get(pair.b), pair })),
  };
}

/**
 * Drawing every pair would be a tangle. Keeping only the strongest links that
 * connect something new gives open figures that look like constellations.
 */
export function spanningLines(pairs, starOf) {
  const parent = new Map();
  const rootOf = (file) => {
    let root = file;
    while (parent.has(root)) root = parent.get(root);
    return root;
  };
  const lines = [];
  for (const pair of pairs) {
    const [a, b] = [rootOf(pair.a), rootOf(pair.b)];
    if (a === b) continue;
    parent.set(a, b);
    lines.push({ from: starOf.get(pair.a), to: starOf.get(pair.b), pair });
  }
  return lines;
}

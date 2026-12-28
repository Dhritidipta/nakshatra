import { drawChart, project } from './draw.js';

const MIN_ZOOM = 1;
const MAX_ZOOM = 9;
const REPLAY_MS = 26_000;
const PICK_DISTANCE = 16;

/** The interactive chart: drawing, zooming, panning, picking stars and replay. */
export function createChartView(canvas, { onPick, onHover, onReplayEnd }) {
  const paint = canvas.getContext('2d');
  let atlas = null;
  let sky = null;
  let view = { zoom: 1, x: 0, y: 0 };
  let moment = Infinity;
  let chosen = null;
  let queued = false;
  let replayStart = null;
  let drag = null;
  let pinch = null;
  const fingers = new Map();

  /** The chart is a square centred in whatever space the page gives it. */
  function square() {
    const { clientWidth: width, clientHeight: height } = canvas;
    const size = Math.min(width, height);
    return { size, left: (width - size) / 2, top: (height - size) / 2 };
  }

  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame((now) => {
      queued = false;
      if (!atlas) return;
      advanceReplay(now);
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      const { size, left, top } = square();
      paint.setTransform(scale, 0, 0, scale, left * scale, top * scale);
      drawChart(paint, size, atlas, sky, { view, moment, chosen });
    });
  }

  function advanceReplay(now) {
    if (replayStart === null) return;
    const progress = (now - replayStart) / REPLAY_MS;
    if (progress >= 1) {
      stopReplay();
    } else {
      moment = progress * (atlas.commits.length - 1);
      setTimeout(redraw);
    }
  }

  function stopReplay() {
    if (replayStart === null) return;
    replayStart = null;
    moment = Infinity;
    onReplayEnd();
    redraw();
  }

  function position(event) {
    const bounds = canvas.getBoundingClientRect();
    const { left, top } = square();
    return { x: event.clientX - bounds.left - left, y: event.clientY - bounds.top - top };
  }

  function starNear(point) {
    if (!sky) return null;
    const at = project(square().size, view);
    let best = null;
    let nearest = PICK_DISTANCE;
    for (const star of sky.stars) {
      const distance = Math.hypot(at.x(star.x) - point.x, at.y(star.y) - point.y);
      if (distance < nearest) [best, nearest] = [star, distance];
    }
    return best;
  }

  /** Zooms while keeping whatever is under `point` in place. */
  function zoomAt(point, factor) {
    const { size } = square();
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor));
    const shift = (coordinate) => (coordinate - size / 2) * (1 / zoom - 1 / view.zoom);
    moveTo({ zoom, x: view.x + shift(point.x), y: view.y + shift(point.y) });
  }

  function moveTo(next) {
    const limit = square().size * 0.4 * (1 - 1 / next.zoom);
    const clamp = (value) => Math.max(-limit, Math.min(limit, value));
    view = { zoom: next.zoom, x: clamp(next.x), y: clamp(next.y) };
    // Until it is zoomed in, a finger on the chart should still scroll the page.
    canvas.style.touchAction = view.zoom > MIN_ZOOM ? 'none' : '';
    redraw();
  }

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoomAt(position(event), Math.exp(-event.deltaY * 0.0015));
  }, { passive: false });

  /** Where two fingers are: the point between them and how far apart they are. */
  function gripOf([a, b]) {
    return { middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  function pinchTo(grip) {
    zoomAt(grip.middle, grip.spread / pinch.spread);
    moveTo({
      zoom: view.zoom,
      x: view.x + (grip.middle.x - pinch.middle.x) / view.zoom,
      y: view.y + (grip.middle.y - pinch.middle.y) / view.zoom,
    });
    pinch = grip;
  }

  function lift(event) {
    fingers.delete(event.pointerId);
    pinch = null;
    drag = null;
    canvas.classList.remove('dragging');
  }

  canvas.addEventListener('pointerdown', (event) => {
    fingers.set(event.pointerId, position(event));
    if (fingers.size === 2) {
      pinch = gripOf([...fingers.values()]);
      drag = null;
      onHover(null, event);
      return;
    }
    if (fingers.size > 2) return;
    drag = { start: position(event), from: view, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    const point = position(event);
    if (fingers.has(event.pointerId)) fingers.set(event.pointerId, point);
    if (pinch) {
      if (fingers.size === 2) pinchTo(gripOf([...fingers.values()]));
      return;
    }
    if (drag) {
      const [dx, dy] = [point.x - drag.start.x, point.y - drag.start.y];
      drag.moved ||= Math.hypot(dx, dy) > 4;
      canvas.classList.toggle('dragging', drag.moved);
      if (drag.moved) moveTo({ zoom: view.zoom, x: drag.from.x + dx / view.zoom, y: drag.from.y + dy / view.zoom });
    }
    const star = drag?.moved ? null : starNear(point);
    canvas.classList.toggle('on-star', Boolean(star));
    onHover(star?.file ?? null, event);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (drag && !drag.moved) onPick(starNear(drag.start)?.file ?? null);
    lift(event);
  });
  canvas.addEventListener('pointercancel', lift);
  // Otherwise the browser may take a pinch for a scroll and cancel it.
  canvas.addEventListener('touchmove', (event) => {
    if (event.touches.length > 1) event.preventDefault();
  }, { passive: false });
  canvas.addEventListener('pointerleave', (event) => onHover(null, event));
  canvas.addEventListener('dblclick', () => moveTo({ zoom: 1, x: 0, y: 0 }));
  new ResizeObserver(redraw).observe(canvas);

  return {
    redraw,
    stopReplay,
    show(newAtlas, newSky) {
      stopReplay();
      [atlas, sky, chosen] = [newAtlas, newSky, null];
      moveTo({ zoom: 1, x: 0, y: 0 });
    },
    choose(files) {
      chosen = files?.length ? new Set(files) : null;
      redraw();
    },
    zoomBy(factor) {
      const middle = square().size / 2;
      zoomAt({ x: middle, y: middle }, factor);
    },
    replay() {
      replayStart = performance.now();
      redraw();
    },
    get isReplaying() {
      return replayStart !== null;
    },
  };
}

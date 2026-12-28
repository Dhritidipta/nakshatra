import { FAINT, INK, PAPER, drawChart } from './draw.js';

const WIDTH = 2400;
const HEIGHT = 3000;
const CHART = 2300;

/** The whole sky with a title below it, sized for a 4:5 print. */
export function renderPoster(atlas, sky, { title, summary }) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const paint = canvas.getContext('2d');
  paint.fillStyle = PAPER;
  paint.fillRect(0, 0, WIDTH, HEIGHT);
  paint.strokeStyle = FAINT;
  paint.lineWidth = 3;
  paint.strokeRect(70, 70, WIDTH - 140, HEIGHT - 140);

  paint.save();
  paint.translate((WIDTH - CHART) / 2, 90);
  drawChart(paint, CHART, atlas, sky, { view: { zoom: 1, x: 0, y: 0 }, moment: Infinity, chosen: null });
  paint.restore();

  paint.textAlign = 'center';
  paint.fillStyle = INK;
  let px = 230;
  do {
    px -= 10;
    paint.font = `${px}px "IM Fell DW Pica", Georgia, serif`;
  } while (paint.measureText(title).width > WIDTH - 400 && px > 60);
  paint.fillText(title, WIDTH / 2, 2640);
  paint.font = 'italic 62px "IM Fell DW Pica", Georgia, serif';
  paint.fillStyle = FAINT;
  paint.fillText(summary, WIDTH / 2, 2770);
  return new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
}

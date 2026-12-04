<template>
  <canvas ref="surface" class="zip-import-pixels" aria-hidden="true"></canvas>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  variant: 'drop' | 'archive';
  point?: { x: number; y: number };
  progress?: number;
  dissolving?: boolean;
}>();
const emit = defineEmits<{ (event: 'resolved'): void }>();

const surface = ref<HTMLCanvasElement>();
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dotColors = ['#d6dfe5', '#a9bac5', '#7793a5', '#385b73', '#203b50'];
const lightInk = [242, 244, 241];
const darkInk = [20, 29, 36];

let context: CanvasRenderingContext2D | null;
let artwork: HTMLCanvasElement | undefined;
let artworkPixels: ImageData | undefined;
let dither: HTMLCanvasElement | undefined;
let ditherPixels: ImageData | undefined;
let ditherContext: CanvasRenderingContext2D | null;
let sizeObserver: ResizeObserver | undefined;
let motionPreference: MediaQueryList | undefined;
let width = 0;
let height = 0;
let ratio = 1;
let frame: number | undefined;
let lastFrame: number | undefined;
let shownProgress = 0;
let dropX = 0.5;
let dropY = 0.5;
let attraction = 0;

function clamp(value: number) {
  return Math.max(0, Math.min(value, 1));
}

function moveToward(current: number, target: number, distance: number) {
  if (Math.abs(target - current) <= distance) return target;
  return current + Math.sign(target - current) * distance;
}

function schedulePaint() {
  if (frame === undefined) frame = requestAnimationFrame(paint);
}

function resizeSurface() {
  const canvas = surface.value;
  if (!canvas || !context) return;
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  artwork = undefined;
  artworkPixels = undefined;
  schedulePaint();
}

function drawDropGrid(ctx: CanvasRenderingContext2D) {
  const dots = dotColors.map(() => new Path2D());
  const x = dropX * width;
  const y = dropY * height;
  const radius = Math.max(48, Math.min(116, height * 0.56));
  for (let row = 3; row < height; row += 6) {
    for (let column = 3; column < width; column += 6) {
      const proximity = clamp(1 - Math.hypot(x - column, y - row) / radius);
      const weight = proximity * attraction;
      const pull = weight * 0.44;
      const left = column + (x - column) * pull;
      const top = row + (y - row) * pull;
      const pixel = 1 + weight * 1.65;
      const shade = Math.min(dotColors.length - 1, Math.floor(weight * dotColors.length));
      dots[shade].rect(Math.round(left - pixel / 2), Math.round(top - pixel / 2), pixel, pixel);
    }
  }
  for (const [index, path] of dots.entries()) {
    ctx.fillStyle = dotColors[index];
    ctx.fill(path);
  }
}

function drawArchiveArt(ctx: CanvasRenderingContext2D) {
  const wall = ctx.createLinearGradient(0, 0, width, height);
  wall.addColorStop(0, '#f4f8fa');
  wall.addColorStop(0.58, '#b8d0e2');
  wall.addColorStop(1, '#718da7');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, width, height);

  const deskY = height * 0.75;
  const desk = ctx.createLinearGradient(0, deskY, 0, height);
  desk.addColorStop(0, '#a7bfd3');
  desk.addColorStop(1, '#dae7ef');
  ctx.fillStyle = desk;
  ctx.fillRect(0, deskY, width, height - deskY);

  ctx.save();
  const scale = Math.min(height / 182, width / 273);
  ctx.translate(width * 0.54, height * 0.53);
  ctx.scale(scale, scale);

  ctx.fillStyle = '#2c4b67a6';
  ctx.filter = 'blur(7px)';
  ctx.beginPath();
  ctx.ellipse(12, 65, 98, 12, -0.045, 0, Math.PI * 2);
  ctx.fill();
  ctx.filter = 'none';

  // The rear sheet catches the light above the package, giving the dither a second silhouette.
  ctx.save();
  ctx.translate(36, -5);
  ctx.rotate(0.23);
  ctx.beginPath();
  ctx.roundRect(-52, -57, 104, 117, 8);
  const sheet = ctx.createLinearGradient(-42, -58, 54, 60);
  sheet.addColorStop(0, '#f8fcff');
  sheet.addColorStop(1, '#83a8c5');
  ctx.fillStyle = sheet;
  ctx.fill();
  ctx.fillStyle = '#8aaec7';
  ctx.fillRect(-20, -27, 49, 3);
  ctx.fillRect(-12, -17, 41, 3);
  ctx.restore();

  ctx.translate(-19, 0);
  ctx.rotate(-0.15);
  ctx.beginPath();
  ctx.moveTo(-65, -55);
  ctx.quadraticCurveTo(-65, -62, -58, -62);
  ctx.lineTo(35, -62);
  ctx.lineTo(63, -34);
  ctx.lineTo(63, 56);
  ctx.quadraticCurveTo(63, 63, 56, 63);
  ctx.lineTo(-58, 63);
  ctx.quadraticCurveTo(-65, 63, -65, 56);
  ctx.closePath();
  const cover = ctx.createLinearGradient(-61, -58, 61, 60);
  cover.addColorStop(0, '#5bafe9');
  cover.addColorStop(0.53, '#177dc4');
  cover.addColorStop(1, '#0c4d80');
  ctx.fillStyle = cover;
  ctx.shadowColor = '#23456075';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 6;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.fillStyle = '#a9d9f5';
  ctx.beginPath();
  ctx.moveTo(35, -62);
  ctx.lineTo(63, -34);
  ctx.lineTo(39, -34);
  ctx.quadraticCurveTo(35, -34, 35, -38);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#175b8d';
  ctx.fillRect(-8, -62, 16, 58);
  for (let tooth = 0; tooth < 12; tooth++) {
    ctx.fillStyle = tooth % 2 ? '#b2d5eb' : '#e5f3fd';
    ctx.fillRect(tooth % 2 ? 0 : -7, tooth * 5 - 62, 7, 3);
  }
  ctx.beginPath();
  ctx.roundRect(-10, -7, 20, 30, 4);
  ctx.fillStyle = '#ecf7ff';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-5, 11, 10, 7, 2);
  ctx.fillStyle = '#296997';
  ctx.fill();
  ctx.restore();
}

function prepareArtwork() {
  if (artwork && artworkPixels) return;
  artwork = document.createElement('canvas');
  artwork.width = Math.round(width * ratio);
  artwork.height = Math.round(height * ratio);
  const artContext = artwork.getContext('2d', { willReadFrequently: true });
  if (!artContext) return;
  artContext.scale(ratio, ratio);
  drawArchiveArt(artContext);
  artworkPixels = artContext.getImageData(0, 0, artwork.width, artwork.height);
}

function quantize(value: number, threshold: number) {
  const steps = 5;
  return Math.min(steps, Math.floor((value / 255) * steps + threshold)) * (255 / steps);
}

function drawArchive(ctx: CanvasRenderingContext2D, progress: number) {
  prepareArtwork();
  if (!artwork || !artworkPixels) return;
  if (progress >= 1) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(artwork, 0, 0, width, height);
    return;
  }

  if (!dither) {
    dither = document.createElement('canvas');
    ditherContext = dither.getContext('2d');
  }
  if (!ditherContext) return;

  const cell = 7 - 4.5 * clamp(progress / 0.52);
  const columns = Math.max(1, Math.round(width / cell));
  const rows = Math.max(1, Math.round(height / cell));
  if (!ditherPixels || dither.width !== columns || dither.height !== rows) {
    dither.width = columns;
    dither.height = rows;
    ditherPixels = ditherContext.createImageData(columns, rows);
  }

  const source = artworkPixels.data;
  const pixels = ditherPixels.data;
  for (let row = 0; row < rows; row++) {
    const colorMix = clamp((progress - 0.24) * 4.3 - (row / rows) * 0.17);
    const sourceRow = Math.floor(((row + 0.5) / rows) * artwork.height) * artwork.width;
    for (let column = 0; column < columns; column++) {
      const sourceColumn = Math.floor(((column + 0.5) / columns) * artwork.width);
      const offset = (sourceRow + sourceColumn) * 4;
      const target = (row * columns + column) * 4;
      const threshold = (bayer[(row % 4) * 4 + (column % 4)] + 0.5) / 16;
      const luminance = (source[offset] * 0.24 + source[offset + 1] * 0.67 + source[offset + 2] * 0.09) / 255;
      const ink = luminance > threshold ? lightInk : darkInk;
      for (let channel = 0; channel < 3; channel++) {
        const color = quantize(source[offset + channel], threshold);
        pixels[target + channel] = ink[channel] + (color - ink[channel]) * colorMix;
      }
      pixels[target + 3] = 255;
    }
  }

  ditherContext.putImageData(ditherPixels, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(dither, 0, 0, width, height);

  const cleanHeight = Math.floor(height * clamp((progress - 0.54) / 0.46));
  if (cleanHeight > 0) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(artwork, 0, 0, artwork.width, cleanHeight * ratio, 0, 0, width, cleanHeight);
  }
}

function paint(time: number) {
  frame = undefined;
  if (!context || !width || !height) return;
  const elapsed = lastFrame === undefined ? 16 : Math.min(48, time - lastFrame);
  const reduceMotion = motionPreference?.matches;
  let moving: boolean;

  if (props.variant === 'drop') {
    const point = props.point;
    const target = point ? 1 : 0;
    if (point) {
      const distance = reduceMotion || !attraction ? 1 : elapsed / 125;
      dropX = moveToward(dropX, clamp(point.x), distance);
      dropY = moveToward(dropY, clamp(point.y), distance);
    }
    attraction = reduceMotion ? target : moveToward(attraction, target, elapsed / 155);
    context.clearRect(0, 0, width, height);
    drawDropGrid(context);
    moving = attraction !== target || Boolean(point && (dropX !== clamp(point.x) || dropY !== clamp(point.y)));
  } else {
    const target = props.dissolving ? 0 : clamp(props.progress ?? 0);
    const duration = props.dissolving ? 255 : 610;
    const previousProgress = shownProgress;
    shownProgress = reduceMotion ? target : moveToward(shownProgress, target, elapsed / duration);
    drawArchive(context, shownProgress);
    if (shownProgress === 1 && (previousProgress < 1 || lastFrame === undefined)) emit('resolved');
    moving = shownProgress !== target;
  }

  lastFrame = moving ? time : undefined;
  if (moving) schedulePaint();
}

watch(() => [props.variant, props.point, props.progress, props.dissolving], schedulePaint);

onMounted(() => {
  const canvas = surface.value;
  if (!canvas) return;
  context = canvas.getContext('2d');
  shownProgress = clamp(props.progress ?? 0);
  motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  motionPreference.addEventListener('change', schedulePaint);
  sizeObserver = new ResizeObserver(resizeSurface);
  sizeObserver.observe(canvas);
  resizeSurface();
});

onBeforeUnmount(() => {
  if (frame !== undefined) cancelAnimationFrame(frame);
  sizeObserver?.disconnect();
  motionPreference?.removeEventListener('change', schedulePaint);
});
</script>

<style scoped>
.zip-import-pixels {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>

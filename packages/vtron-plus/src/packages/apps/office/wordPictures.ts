export const wordPictureSelector = 'span[data-word-picture]';
export const wordPictureSource = 'data-word-source-picture';
export const wordPictureWraps = ['inline', 'square-left', 'square-right', 'top-bottom', 'behind', 'front'] as const;
export type WordPictureWrap = (typeof wordPictureWraps)[number];
export const wordPictureWrapLabels: Record<WordPictureWrap, string> = {
  inline: '嵌入型', 'square-left': '四周型 · 靠左', 'square-right': '四周型 · 靠右',
  'top-bottom': '上下型', behind: '衬于文字下方', front: '浮于文字上方',
};
export const wordPictureCropSides = ['left', 'top', 'right', 'bottom'] as const;

export interface WordPicture {
  // Use twips for dimensions and offsets and thousandths of a percent for crop.
  width: number;
  height: number;
  wrap: WordPictureWrap;
  x: number;
  y: number;
  locked: boolean;
  crop: Record<(typeof wordPictureCropSides)[number], number>;
}

export interface WordPictureDraft extends WordPicture {
  alt: string;
}

export function normalizeWordPicture(value: Partial<WordPicture> = {}): WordPicture {
  const integer = (n: unknown, min: number, max: number, fallback = 0) =>
    typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback;
  const crop = {
    left: integer(value.crop?.left, 0, 99999), top: integer(value.crop?.top, 0, 99999),
    right: integer(value.crop?.right, 0, 99999), bottom: integer(value.crop?.bottom, 0, 99999),
  };
  if (crop.left + crop.right >= 100000) crop.left = crop.right = 0;
  if (crop.top + crop.bottom >= 100000) crop.top = crop.bottom = 0;
  return {
    width: integer(value.width, 1, 158400),
    height: integer(value.height, 1, 158400),
    wrap: value.wrap && wordPictureWraps.includes(value.wrap) ? value.wrap : 'inline',
    x: integer(value.x, -158400, 158400),
    y: integer(value.y, -158400, 158400),
    locked: value.locked !== false,
    crop,
  };
}

export function readWordPicture(element: HTMLElement) {
  try { return normalizeWordPicture(JSON.parse(element.dataset.wordPicture || '{}') || {}); }
  catch { return normalizeWordPicture(); }
}

export function wordPictureCropCss({ crop }: WordPicture) {
  const w = 100000 - crop.left - crop.right;
  const h = 100000 - crop.top - crop.bottom;
  return { width: 10000000 / w + '%', height: 10000000 / h + '%', left: -100 * crop.left / w + '%', top: -100 * crop.top / h + '%' };
}

export function makeWordPicture(src: string, alt: string, model: WordPicture, source?: string | null) {
  const element = document.createElement('span');
  element.dataset.wordPicture = JSON.stringify(model);
  element.dataset.wordWrap = model.wrap;
  if (source && /^\d{1,8}$/.test(source)) element.setAttribute(wordPictureSource, source);
  element.contentEditable = 'false';
  if (model.width) element.style.setProperty('--word-picture-width', model.width / 15 + 'px');
  if (model.width && model.height) element.style.setProperty('--word-picture-ratio', model.width + ' / ' + model.height);
  if (model.x) element.style.setProperty('--word-picture-x', model.x / 15 + 'px');
  if (model.y) element.style.setProperty('--word-picture-y', model.y / 15 + 'px');

  const frame = document.createElement('span');
  frame.dataset.wordPictureFrame = '';
  const image = document.createElement('img');
  image.src = src;
  image.alt = alt.slice(0, 1000);
  image.draggable = false;
  if (model.width && model.height) {
    element.dataset.wordPictureSized = '';
    for (const [name, size] of Object.entries(wordPictureCropCss(model))) image.style.setProperty(name, size);
  }
  frame.append(image);
  element.append(frame);
  return element;
}

export function legacyWordPicture(image: HTMLImageElement) {
  function dimension(axis: 'width' | 'height') {
    const value = image.style[axis];
    if (/^[\d.]+(pt|px)$/.test(value)) return parseFloat(value) * (value.endsWith('pt') ? 20 : 15);
    return Number(image.getAttribute(axis)) * 15;
  }
  return normalizeWordPicture({ width: dimension('width'), height: dimension('height') });
}

export async function wordPictureSize(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('无法读取图片尺寸');
  return { width: image.naturalWidth * 15, height: image.naturalHeight * 15 };
}

export function fitWordPicture(model: WordPicture, natural: { width: number; height: number }, maxWidth: number, maxHeight: number) {
  const ratio = Math.max(1 / 10000, natural.width / natural.height);
  const width = model.width || (model.height ? model.height * ratio : natural.width);
  const height = model.height || width / ratio;
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return normalizeWordPicture({ ...model, width: Math.max(1, width * scale), height: Math.max(1, height * scale) });
}

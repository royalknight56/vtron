import {
  normalizeWordPicture, readWordPicture, wordPictureSelector, wordPictureSource, wordPictureCropSides,
  type WordPicture,
} from './wordPictures';

const wp = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const a = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const pic = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const wordPictureRelationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function find(el: Element | undefined, ns: string, tag: string) {
  return el?.getElementsByTagNameNS(ns, tag)[0];
}
const emu = (twips: number) => twips * 635;

export function drawingWordPicture(drawing: Element) {
  const container = find(drawing, wp, 'inline') || find(drawing, wp, 'anchor');
  const picture = find(container, pic, 'pic');
  const blip = find(picture, a, 'blip');
  const image = blip?.getAttributeNS(wordPictureRelationship, 'embed');
  if (!container || !picture || !image) return;
  const extent = find(container, wp, 'extent');
  const sourceRect = find(picture, a, 'srcRect');
  const crop = Object.fromEntries(wordPictureCropSides.map(side => [side, Number(sourceRect?.getAttribute(side[0]))])) as WordPicture['crop'];
  const h = find(container, wp, 'positionH');
  const v = find(container, wp, 'positionV');
  const x = Number(find(h, wp, 'posOffset')?.textContent || 0) / 635;
  const y = Number(find(v, wp, 'posOffset')?.textContent || 0) / 635;
  const aligned = find(h, wp, 'align')?.textContent;
  let wrap: WordPicture['wrap'] = 'inline';
  if (container.localName === 'anchor') {
    if (find(container, wp, 'wrapTopAndBottom')) wrap = 'top-bottom';
    else if (find(container, wp, 'wrapNone'))
      wrap = ['1', 'true'].includes(container.getAttribute('behindDoc') || '') ? 'behind' : 'front';
    else wrap = aligned === 'right' || (x > 3600 && !aligned) ? 'square-right' : 'square-left';
  }
  const metadata = find(container, wp, 'docPr');
  return {
    image,
    alt: metadata?.getAttribute('descr') ?? metadata?.getAttribute('name') ?? '图片',
    model: normalizeWordPicture({
      width: Number(extent?.getAttribute('cx')) / 635,
      height: Number(extent?.getAttribute('cy')) / 635,
      locked: find(container, a, 'graphicFrameLocks')?.getAttribute('noChangeAspect') !== '0',
      wrap, x, y, crop,
    }),
  };
}

export function wordImageAsset(src: string) {
  const match = /^data:image\/(png|jpeg|jpg|gif|webp);base64,([a-z\d+/=\s]+)$/i.exec(src);
  if (!match) return;
  const type = match[1].toLowerCase();
  return { ext: type === 'jpeg' ? 'jpg' : type, data: match[2] };
}

function placement(model: WordPicture) {
  const floating = model.wrap !== 'inline';
  const square = model.wrap === 'square-left' || model.wrap === 'square-right';
  const layered = model.wrap === 'behind' || model.wrap === 'front';
  const alignment = square ? model.wrap === 'square-right' ? 'right' : 'left' : '';
  const attributes = floating
    ? ` distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="${model.wrap === 'behind' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"`
    : '';
  const position = floating
    ? '<wp:simplePos x="0" y="0"/>' +
      `<wp:positionH relativeFrom="${layered ? 'character' : 'column'}">${alignment ? '<wp:align>' + alignment + '</wp:align>' : '<wp:posOffset>' + emu(model.x) + '</wp:posOffset>'}</wp:positionH>` +
      `<wp:positionV relativeFrom="${layered ? 'line' : 'paragraph'}"><wp:posOffset>${emu(model.y)}</wp:posOffset></wp:positionV>`
    : '';
  const wrap = square ? '<wp:wrapSquare wrapText="bothSides"/>' :
    model.wrap === 'top-bottom' ? '<wp:wrapTopAndBottom/>' : layered ? '<wp:wrapNone/>' : '';
  return { tag: floating ? 'anchor' : 'inline', attributes, position, wrap };
}

function cropXml(model: WordPicture) {
  const values = wordPictureCropSides.map(side => [side[0], model.crop[side]] as const).filter(([, value]) => value !== 0);
  return values.length ? '<a:srcRect' + values.map(([side, value]) => ` ${side}="${value}"`).join('') + '/>' : '';
}

export function wordDrawingXml(model: WordPicture, id: number, relationship: string, alt: string, escape: (text: string) => string) {
  const layout = placement(model);
  const extent = `cx="${emu(model.width)}" cy="${emu(model.height)}"`;
  return `<w:drawing><wp:${layout.tag} xmlns:wp="${wp}" xmlns:a="${a}" xmlns:pic="${pic}"${layout.attributes}>` +
    layout.position + `<wp:extent ${extent}/>` + layout.wrap +
    `<wp:docPr id="${id}" name="图片 ${id}" descr="${escape(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="${model.locked ? 1 : 0}"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="${pic}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="图片 ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relationship}"/>${cropXml(model)}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:${layout.tag}></w:drawing>`;
}

function patchDrawing(drawing: Element, previous: WordPicture, current: WordPicture, previousAlt: string, alt: string) {
  let container = find(drawing, wp, 'inline') || find(drawing, wp, 'anchor');
  const picture = find(container, pic, 'pic');
  if (!container || !picture) return false;
  const doc = drawing.ownerDocument;
  const created = (ns: string, tag: string) => doc.createElementNS(ns, tag);
  const extent = find(container, wp, 'extent');
  if (!extent) return false;
  if (current.width !== previous.width || current.height !== previous.height) {
    const transform = find(find(picture, pic, 'spPr'), a, 'xfrm');
    for (const target of [extent, find(transform, a, 'ext')]) {
      if (!target) continue;
      target.setAttribute('cx', String(emu(current.width)));
      target.setAttribute('cy', String(emu(current.height)));
    }
  }
  if (alt !== previousAlt) find(container, wp, 'docPr')?.setAttribute('descr', alt);
  if (current.locked !== previous.locked) {
    let frame = find(container, wp, 'cNvGraphicFramePr');
    if (!frame) {
      frame = created(wp, 'wp:cNvGraphicFramePr');
      container.insertBefore(frame, find(container, a, 'graphic') || null);
    }
    const lock = find(frame, a, 'graphicFrameLocks') || frame.appendChild(created(a, 'a:graphicFrameLocks'));
    lock.setAttribute('noChangeAspect', current.locked ? '1' : '0');
  }
  if (JSON.stringify(previous.crop) !== JSON.stringify(current.crop)) {
    const fill = find(picture, pic, 'blipFill');
    const blip = find(fill, a, 'blip');
    if (!fill || !blip) return false;
    const old = find(fill, a, 'srcRect');
    if (wordPictureCropSides.some(side => current.crop[side])) {
      const crop = old || fill.insertBefore(created(a, 'a:srcRect'), blip.nextSibling);
      for (const side of wordPictureCropSides) {
        if (current.crop[side]) crop.setAttribute(side[0], String(current.crop[side]));
        else crop.removeAttribute(side[0]);
      }
    } else old?.remove();
  }
  if (previous.wrap !== current.wrap || previous.x !== current.x || previous.y !== current.y) {
    const layout = placement(current);
    const parsed = new DOMParser().parseFromString(
      `<wp:${layout.tag} xmlns:wp="${wp}"${layout.attributes}>${layout.position}${layout.wrap}</wp:${layout.tag}>`, 'application/xml'
    ).documentElement;
    if (container.localName !== layout.tag) {
      const replacement = created(wp, 'wp:' + layout.tag);
      replacement.append(...Array.from(container.childNodes));
      container.replaceWith(replacement);
      container = replacement;
    }
    for (const attribute of Array.from(parsed.attributes)) {
      if (!attribute.namespaceURI) container.setAttribute(attribute.name, attribute.value);
    }
    const managed = ['simplePos', 'positionH', 'positionV', 'wrapNone', 'wrapSquare', 'wrapTight', 'wrapThrough', 'wrapTopAndBottom'];
    for (const child of Array.from(container.children))
      if (child.namespaceURI === wp && managed.includes(child.localName)) child.remove();
    for (const child of Array.from(parsed.children)) {
      const reference = child.localName.startsWith('wrap') ? find(container, wp, 'docPr') : extent;
      container.insertBefore(doc.importNode(child, true), reference || null);
    }
  }
  return true;
}

export function patchWordDocxPictures(doc: XMLDocument, before: HTMLElement, after: HTMLElement) {
  const drawings = Array.from(doc.getElementsByTagNameNS(w, 'drawing'));
  const selector = wordPictureSelector + '[' + wordPictureSource + ']';
  const current = new Map<string, HTMLElement>();
  for (const picture of Array.from(after.querySelectorAll<HTMLElement>(selector))) {
    const id = picture.getAttribute(wordPictureSource)!;
    if (current.has(id)) return false;
    current.set(id, picture);
  }
  for (const old of Array.from(before.querySelectorAll<HTMLElement>(selector))) {
    const id = old.getAttribute(wordPictureSource)!;
    const picture = current.get(id);
    const drawing = drawings[Number(id)];
    if (!drawing) return false;
    if (!picture) {
      // The picture was removed by deleting its inline anchor in the editor.
      drawing.remove();
      const block = old.parentElement;
      old.remove();
      if (block && !block.hasChildNodes()) {
        const sourceId = block.getAttribute('data-word-source-paragraph');
        const matching = Array.from(after.querySelectorAll('[data-word-source-paragraph]'))
          .find(el => el.getAttribute('data-word-source-paragraph') === sourceId);
        if (matching?.childNodes.length === 1 && matching.firstElementChild?.tagName === 'BR')
          block.append(matching.firstElementChild.cloneNode(true));
      }
      continue;
    }
    if (old.isEqualNode(picture)) continue;
    const oldImage = old.querySelector('img');
    const image = picture.querySelector('img');
    if (!oldImage || !image || oldImage.getAttribute('src') !== image.getAttribute('src')) return false;
    if (!patchDrawing(drawing, readWordPicture(old), readWordPicture(picture), oldImage.alt, image.alt)) return false;
    const copy = old.cloneNode(true);
    const owner = old.parentElement;
    const paragraphId = owner?.getAttribute('data-word-source-paragraph');
    // Chromium can leave a floating anchor next to its paragraph after
    // replacing it. Keep the equivalent edge anchor inside the native paragraph.
    if (paragraphId && owner?.firstChild === old && picture.nextSibling instanceof Element &&
        picture.nextSibling.getAttribute('data-word-source-paragraph') === paragraphId) {
      picture.nextSibling.prepend(copy);
      picture.remove();
    } else if (paragraphId && owner?.lastChild === old && picture.previousSibling instanceof Element &&
        picture.previousSibling.getAttribute('data-word-source-paragraph') === paragraphId) {
      picture.previousSibling.append(copy);
      picture.remove();
    } else picture.replaceWith(copy);
  }
  return true;
}

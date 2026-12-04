import type JSZip from 'jszip';
import { type CommentText, type CommentThread, type WordComment, wordComments } from './wordComments';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const w14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
const w15 = 'http://schemas.microsoft.com/office/word/2012/wordml';
const cid = 'http://schemas.microsoft.com/office/word/2016/wordml/cid';
const cex = 'http://schemas.microsoft.com/office/word/2018/wordml/cex';
const mc = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const xmlns = 'http://www.w3.org/2000/xmlns/';
const relNS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const typeNS = 'http://schemas.openxmlformats.org/package/2006/content-types';
const relPath = 'word/_rels/document.xml.rels';
const typePath = '[Content_Types].xml';
const parts = {
  comments: [word, 'w:comments', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments'],
  commentsExtended: [w15, 'w15:commentsEx', 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended'],
  commentsIds: [cid, 'w16cid:commentsIds', 'http://schemas.microsoft.com/office/2016/09/relationships/commentsIds'],
  commentsExtensible: [cex, 'w16cex:commentsExtensible', 'http://schemas.microsoft.com/office/2018/08/relationships/commentsExtensible'],
} as const;
type Part = keyof typeof parts;
interface ReplyAnchors {
  existing: Set<string>;
  added: string[];
}

const xml = (source: string) => new DOMParser().parseFromString(source, 'application/xml');
const serialize = (doc: XMLDocument) => new XMLSerializer().serializeToString(doc);
const elements = (node: Document | Element, ns: string, name: string) =>
  Array.from(node.getElementsByTagNameNS(ns, name));
const get = (el: Element | undefined, ns: string, name: string) => el?.getAttributeNS(ns, name) || '';
const paraId = (node: Element) => get(elements(node, word, 'p').at(-1), w14, 'paraId').toUpperCase();

function lookupPart(rels: Document | null, part: Part) {
  return Array.from(rels?.getElementsByTagNameNS(relNS, 'Relationship') || []).find(el =>
    el.getAttribute('Type') === parts[part][2] && el.getAttribute('TargetMode') !== 'External');
}

function partPath(target: string) {
  return new URL(target, 'https://package.invalid/word/document.xml').pathname.slice(1);
}

function readComment(node: Element): CommentText {
  return {
    text: elements(node, word, 'p').map(p => elements(p, word, '*').map(el => {
      if (el.localName === 't') return el.textContent || '';
      if (el.localName === 'br' || el.localName === 'cr') return '\n';
      if (el.localName === 'tab') return '\t';
      return '';
    }).join('')).join('\n'),
    author: get(node, word, 'author'),
    date: get(node, word, 'date'),
    initials: get(node, word, 'initials'),
  };
}

export async function readWordDocxComments(zip: JSZip, rels: XMLDocument | null) {
  const [main, extended] = await Promise.all((['comments', 'commentsExtended'] as const).map(async part => {
    const target = lookupPart(rels, part)?.getAttribute('Target') || part + '.xml';
    const source = await zip.file(partPath(target))?.async('string');
    return source ? xml(source) : undefined;
  }));
  const result = new Map<string, CommentThread>();
  if (!main) return result;
  const metadata = new Map(extended ? elements(extended, w15, 'commentEx').map(el =>
    [get(el, w15, 'paraId').toUpperCase(), el]) : []);
  const records = elements(main, word, 'comment').map(el => ({
    ...readComment(el), id: get(el, word, 'id'), para: paraId(el),
  }));
  const byParagraph = new Map(records.filter(row => row.para).map(row => [row.para, row]));
  function parent(para: string) {
    return byParagraph.get(get(metadata.get(para), w15, 'paraIdParent').toUpperCase());
  }
  const replies = new Set<string>();
  for (const { id, para, ...entry } of records) {
    result.set(id, {
      ...entry, replies: [], resolved: ['1', 'true', 'on'].includes(get(metadata.get(para), w15, 'done')),
    });
  }
  for (const { id, para, ...entry } of records) {
    const immediate = parent(para);
    if (!immediate) continue;
    const visited = new Set([id]);
    let root = immediate;
    while (!visited.has(root.id)) {
      visited.add(root.id);
      const ancestor = parent(root.para);
      if (!ancestor) {
        result.get(root.id)?.replies.push({ ...entry, id, parentId: immediate.id === root.id ? undefined : immediate.id });
        replies.add(id);
        break;
      }
      root = ancestor;
    }
  }
  // Native Word emits anchors for replies as well. Expose only the thread's
  // root to the editing surface and keep the other notes in its reply list.
  for (const id of replies) result.delete(id);
  return result;
}

function freshPart(part: Part) {
  const [ns, qualifiedName] = parts[part];
  return document.implementation.createDocument(ns, qualifiedName);
}

function editorForComments(main: XMLDocument, extended?: XMLDocument, ids?: XMLDocument, extensible?: XMLDocument,
    body?: XMLDocument) {
  const root = main.documentElement;
  const comments = new Map(elements(main, word, 'comment').map(el => [get(el, word, 'id'), el]));
  const ex = new Map(extended ? elements(extended, w15, 'commentEx').map(el => [get(el, w15, 'paraId').toUpperCase(), el]) : []);
  const durable = new Map(ids ? elements(ids, cid, 'commentId').map(el => [get(el, cid, 'paraId').toUpperCase(), el]) : []);
  const extra = new Map(extensible ? elements(extensible, cex, 'commentExtensible').map(el =>
    [get(el, cex, 'durableId').toUpperCase(), el]) : []);
  const paragraphIds = new Set([main, body].flatMap(doc => doc ? elements(doc, word, 'p').map(el =>
    get(el, w14, 'paraId').toUpperCase()) : []));
  const durableIds = new Set([...Array.from(durable.values(), el => get(el, cid, 'durableId').toUpperCase()), ...extra.keys()]);
  const replyAnchors = new Map<string, ReplyAnchors>();
  const removedIds = new Set<string>();
  let nextComment = 0, nextHex = 0;
  let mainChanged = false, extendedChanged = false, idsChanged = false, extensibleChanged = false;
  function nextId() {
    while (comments.has(String(nextComment))) nextComment++;
    return String(nextComment++);
  }
  function hexId(used: Set<string>) {
    let id: string;
    do id = (++nextHex).toString(16).padStart(8, '0').toUpperCase();
    while (used.has(id));
    used.add(id);
    return id;
  }
  function writeText(el: Element, body: string, existingPara = '') {
    const p = body.split('\n').map((line, index) => {
      const paragraph = main.createElementNS(word, 'w:p');
      if (!index) {
        const mark = paragraph.appendChild(main.createElementNS(word, 'w:r'));
        mark.append(main.createElementNS(word, 'w:annotationRef'));
      }
      const run = main.createElementNS(word, 'w:r');
      for (const [index, segment] of line.split('\t').entries()) {
        if (index) run.append(main.createElementNS(word, 'w:tab'));
        const text = main.createElementNS(word, 'w:t');
        text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
        text.textContent = segment;
        run.append(text);
      }
      paragraph.append(run);
      return paragraph;
    });
    if (existingPara) p.at(-1)!.setAttributeNS(w14, 'w14:paraId', existingPara);
    el.replaceChildren(...p);
    mainChanged = true;
  }
  function add(id: string, entry: CommentText) {
    const node = main.createElementNS(word, 'w:comment');
    node.setAttributeNS(word, 'w:id', id);
    node.setAttributeNS(word, 'w:author', entry.author);
    node.setAttributeNS(word, 'w:initials', entry.initials);
    if (entry.date && Number.isFinite(Date.parse(entry.date))) node.setAttributeNS(word, 'w:date', entry.date);
    writeText(node, entry.text);
    comments.set(id, node);
    root.append(node);
    return node;
  }
  function ensureParagraph(node: Element) {
    const existing = paraId(node);
    if (existing) return existing;
    let last = elements(node, word, 'p').at(-1);
    if (!last) last = node.appendChild(main.createElementNS(word, 'w:p'));
    const id = hexId(paragraphIds);
    let prefix = root.lookupPrefix(w14) || 'w14';
    // A package can use a different binding for an otherwise conventional prefix.
    while (root.lookupNamespaceURI(prefix) && root.lookupNamespaceURI(prefix) !== w14) prefix += 'x';
    root.setAttributeNS(xmlns, 'xmlns:' + prefix, w14);
    last.setAttributeNS(w14, prefix + ':paraId', id);
    const ignorable = new Set(get(root, mc, 'Ignorable').split(/\s+/).filter(Boolean));
    ignorable.add(prefix);
    root.setAttributeNS(mc, 'mc:Ignorable', [...ignorable].join(' '));
    mainChanged = true;
    return id;
  }
  function ensureMetadata(node: Element) {
    const key = ensureParagraph(node);
    let entry = ex.get(key);
    if (!entry) {
      extended ||= freshPart('commentsExtended');
      entry = extended.createElementNS(w15, 'w15:commentEx');
      entry.setAttributeNS(w15, 'w15:paraId', key);
      extended.documentElement.append(entry);
      ex.set(key, entry);
      extendedChanged = true;
    }
    if (ids && !durable.has(key)) {
      const id = hexId(durableIds);
      const mapping = ids.createElementNS(cid, 'w16cid:commentId');
      mapping.setAttributeNS(cid, 'w16cid:paraId', key);
      mapping.setAttributeNS(cid, 'w16cid:durableId', id);
      ids.documentElement.append(mapping);
      durable.set(key, mapping);
      idsChanged = true;
      if (extensible) {
        const info = extensible.createElementNS(cex, 'w16cex:commentExtensible');
        info.setAttributeNS(cex, 'w16cex:durableId', id);
        const date = get(node, word, 'date');
        if (date && Number.isFinite(Date.parse(date))) info.setAttributeNS(cex, 'w16cex:dateUtc', new Date(date).toISOString());
        extensible.documentElement.append(info);
        extra.set(id, info);
        extensibleChanged = true;
      }
    }
    return entry;
  }
  function remove(id: string) {
    const node = comments.get(id);
    if (!node) return;
    const key = paraId(node);
    const metadata = ex.get(key), mapping = durable.get(key);
    const info = extra.get(get(mapping, cid, 'durableId').toUpperCase());
    removedIds.add(id);
    node.remove();
    if (metadata) { metadata.remove(); extendedChanged = true; }
    if (mapping) { mapping.remove(); idsChanged = true; }
    if (info) { info.remove(); extensibleChanged = true; }
    mainChanged = true;
  }
  function update(id: string, thread: CommentThread, previous?: CommentThread) {
    const root = previous ? comments.get(id) : add(id, thread);
    if (!root) return false;
    if (previous && thread.text !== previous.text) writeText(root, thread.text, paraId(root));
    const oldReplies = new Map(previous?.replies.map(reply => [reply.id, reply]));
    const keptReplies = new Map<string, Element>();
    const newReplies: string[] = [];
    for (const reply of thread.replies) {
      const old = oldReplies.get(reply.id);
      const node = old ? comments.get(reply.id) : add(nextId(), reply);
      if (!node) return false;
      if (!old) newReplies.push(get(node, word, 'id'));
      if (old && reply.text !== old.text) writeText(node, reply.text, paraId(node));
      keptReplies.set(reply.id, node);
    }
    if (newReplies.length) replyAnchors.set(id, {
      existing: new Set(thread.replies.filter(reply => oldReplies.has(reply.id)).map(reply => reply.id)),
      added: newReplies,
    });
    if (thread.resolved || previous?.resolved || thread.replies.length) {
      const meta = ensureMetadata(root);
      if (thread.resolved || previous?.resolved !== thread.resolved) {
        meta.setAttributeNS(w15, 'w15:done', thread.resolved ? '1' : '0');
        extendedChanged = true;
      }
      for (const reply of thread.replies) {
        const node = keptReplies.get(reply.id)!;
        const parent = (reply.parentId && keptReplies.get(reply.parentId)) || root;
        const entry = ensureMetadata(node);
        const parentKey = ensureParagraph(parent);
        if (get(entry, w15, 'paraIdParent').toUpperCase() !== parentKey) {
          entry.setAttributeNS(w15, 'w15:paraIdParent', parentKey);
          extendedChanged = true;
        }
      }
    }
    for (const id of oldReplies.keys()) if (!keptReplies.has(id)) remove(id);
    return true;
  }
  function changedParts(): [Part, XMLDocument][] {
    const result: [Part, XMLDocument][] = [];
    if (mainChanged) result.push(['comments', main]);
    if (extended && extendedChanged) result.push(['commentsExtended', extended]);
    if (ids && idsChanged) result.push(['commentsIds', ids]);
    if (extensible && extensibleChanged) result.push(['commentsExtensible', extensible]);
    return result;
  }
  return { nextId, update, remove, changedParts, replyAnchors, removedIds };
}

function contentType(part: Part) {
  return 'application/vnd.openxmlformats-officedocument.wordprocessingml.' + part + '+xml';
}

export function writeWordDocxComments(zip: JSZip, comments: WordComment[], relationships: string[]) {
  if (!comments.length) return { overrides: '', anchorReplies: (source: string) => source };
  const threaded = comments.some(entry => entry.resolved || entry.replies.length);
  const editor = editorForComments(freshPart('comments'), undefined,
    threaded ? freshPart('commentsIds') : undefined, threaded ? freshPart('commentsExtensible') : undefined);
  // The range IDs already use [0, number of roots). Reserve that interval for roots.
  for (const _ of comments) editor.nextId();
  comments.forEach((entry, id) => editor.update(String(id), entry));
  const overrides = editor.changedParts().map(([part, doc]) => {
    zip.file('word/' + part + '.xml', serialize(doc));
    relationships.push(`<Relationship Id="rIdVtron${part}" Type="${parts[part][2]}" Target="${part}.xml"/>`);
    return `<Override PartName="/word/${part}.xml" ContentType="${contentType(part)}"/>`;
  }).join('');
  return {
    overrides,
    anchorReplies(source: string) {
      if (!editor.replyAnchors.size) return source;
      const doc = xml(source);
      if (!updateCommentAnchors(doc, editor.replyAnchors, editor.removedIds))
        throw new Error('无法保存批注在正文中的位置');
      return serialize(doc);
    }
  };
}

function updateCommentAnchors(doc: XMLDocument, replyAnchors: Map<string, ReplyAnchors>, removed: Set<string>) {
  const starts = new Map<string, Element>(), ends = new Map<string, Element>(), refs = new Map<string, Element>();
  for (const [name, entries] of [['commentRangeStart', starts], ['commentRangeEnd', ends], ['commentReference', refs]] as const) {
    for (const el of elements(doc, word, name)) {
      const id = get(el, word, 'id');
      if (!removed.has(id)) {
        entries.set(id, el);
        continue;
      }
      const run = el.parentElement;
      if (name === 'commentReference' && run?.namespaceURI === word && run.localName === 'r' &&
          Array.from(run.children).every(child => child === el || child.localName === 'rPr')) run.remove();
      else el.remove();
    }
  }
  const copy = (node: Element, id: string) => {
    const clone = node.cloneNode() as Element;
    clone.setAttributeNS(word, 'w:id', id);
    return clone;
  };
  function lastAdjacentReply(anchor: Element, associated: Set<Element>) {
    let last = anchor;
    for (let node = anchor.nextElementSibling; node; node = node.nextElementSibling) {
      if (associated.has(node)) last = node;
      else if (node.namespaceURI !== word || !['commentRangeStart', 'commentRangeEnd'].includes(node.localName)) break;
    }
    return last;
  }
  for (const [rootId, { existing, added }] of replyAnchors) {
    const ref = refs.get(rootId);
    const run = ref?.parentElement;
    if (!ref || !run || run.namespaceURI !== word || run.localName !== 'r') return false;
    const start = starts.get(rootId), end = ends.get(rootId);
    if (start && end) {
      const startsOfReplies = new Set([...existing].map(id => starts.get(id)).filter((node): node is Element => !!node));
      lastAdjacentReply(start, startsOfReplies).after(...added.map(id => copy(start, id)));
    }
    const referencesOfReplies = new Set([...existing].map(id => refs.get(id)?.parentElement)
      .filter((node): node is HTMLElement => !!node));
    lastAdjacentReply(run, referencesOfReplies).after(...added.flatMap(id => {
      const replyRun = run.cloneNode() as Element;
      const props = Array.from(run.children).find(child => child.localName === 'rPr' && child.namespaceURI === word);
      if (props) replyRun.append(props.cloneNode(true));
      replyRun.append(copy(ref, id));
      return start && end ? [copy(end, id), replyRun] : [replyRun];
    }));
  }
  return true;
}

interface CommentEdit {
  id: string;
  previous?: WordComment;
  thread?: WordComment;
  anchors?: CommentAnchor[];
}
interface CommentAnchor {
  block: HTMLElement;
  offset: number;
  text: string;
  kind: 'rangeStart' | 'rangeEnd' | 'point';
}

// Ignore metadata on corresponding anchors when matching the editor's body to
// the source. Removing a root also removes the range attached to that root.
export function collectWordDocxCommentEdits(before: HTMLElement, after: HTMLElement, paragraphAttribute: string) {
  const paragraphSelector = '[' + paragraphAttribute + ']';
  const prior = new Map(wordComments(before).map(thread => [thread.start.dataset.wordComment!, thread]));
  const edits: CommentEdit[] = [];
  const current = wordComments(after);
  const newMarkers = new Set<HTMLElement>();
  for (const thread of current) {
    const id = thread.start.dataset.wordComment!;
    const previous = prior.get(id);
    if (!previous) {
      const points: [HTMLElement, CommentAnchor['kind']][] = thread.end
        ? [[thread.start, 'rangeStart'], [thread.end, 'rangeEnd']]
        : [[thread.start, 'point']];
      const anchors: CommentAnchor[] = [];
      for (const [marker, kind] of points) {
        const block = marker.closest<HTMLElement>(paragraphSelector);
        if (!block) return;
        const range = marker.ownerDocument.createRange();
        range.selectNodeContents(block);
        range.setEndBefore(marker);
        anchors.push({ block, offset: range.toString().length, text: block.textContent || '', kind });
        newMarkers.add(marker);
      }
      edits.push({ id, thread, anchors });
      continue;
    }
    prior.delete(id);
    if (!previous.start.cloneNode().isEqualNode(thread.start.cloneNode())) {
      edits.push({ id, previous, thread });
      thread.start.replaceWith(previous.start.cloneNode(true));
    }
  }
  const originalBlocks = new Map(Array.from(before.querySelectorAll<HTMLElement>(paragraphSelector), block =>
    [block.getAttribute(paragraphAttribute), block]));
  for (const marker of newMarkers) {
    const block = marker.closest<HTMLElement>(paragraphSelector)!;
    const original = originalBlocks.get(block.getAttribute(paragraphAttribute));
    // Blink converts spaces at a newly inserted boundary to nonbreaking ones.
    // Only convert a space back when the same position in the source was a space.
    for (const [neighbor, beforeMarker] of [[marker.previousSibling, true], [marker.nextSibling, false]] as const) {
      if (neighbor?.nodeType !== Node.TEXT_NODE || !original) continue;
      const range = marker.ownerDocument.createRange();
      range.selectNodeContents(block);
      range.setEndBefore(neighbor);
      const start = range.toString().length;
      neighbor.textContent = neighbor.textContent!.replace(/\u00a0/g, (value, index) => {
        const boundary = beforeMarker ? /^\u00a0*$/.test(neighbor.textContent!.slice(index + 1))
          : /^\u00a0*$/.test(neighbor.textContent!.slice(0, index));
        return boundary && original.textContent?.[start + index] === ' ' ? ' ' : value;
      });
    }
    marker.remove();
  }
  for (const edit of edits)
    for (const anchor of edit.anchors || []) anchor.text = anchor.block.textContent || '';
  for (const [id, previous] of prior) {
    previous.start.remove();
    previous.end?.remove();
    after.querySelectorAll<HTMLElement>('[data-word-comment-end]').forEach(end => {
      if (end.dataset.wordCommentEnd === id) end.remove();
    });
    edits.push({ id, previous });
  }
  if (edits.length) for (const root of [before, after]) root.normalize();
  return edits;
}

function placeAnchor(paragraph: Element, anchor: CommentAnchor, id: string) {
  const children = Array.from(paragraph.children).filter(el => el.localName !== 'pPr');
  const valid = children.every(el => el.namespaceURI === word &&
    (['commentRangeStart', 'commentRangeEnd'].includes(el.localName) ||
      (el.localName === 'r' && Array.from(el.children).every(child =>
        child.namespaceURI === word && ['rPr', 't', 'tab', 'commentReference'].includes(child.localName)))));
  if (!valid) return false;
  const doc = paragraph.ownerDocument;
  const reference = doc.createElementNS(word, 'w:commentReference');
  reference.setAttributeNS(word, 'w:id', id);
  const run = doc.createElementNS(word, 'w:r');
  run.append(reference);
  const name = anchor.kind === 'rangeStart' ? 'commentRangeStart' : 'commentRangeEnd';
  const boundary = doc.createElementNS(word, 'w:' + name);
  boundary.setAttributeNS(word, 'w:id', id);
  const nodes = anchor.kind === 'point' ? [run] : anchor.kind === 'rangeStart' ? [boundary] : [boundary, run];
  const runs = children.filter(el => el.localName === 'r');
  const textNodes = runs.flatMap(el => Array.from(el.children).filter(child => ['t', 'tab'].includes(child.localName)));
  const value = (el: Element) => el.localName === 'tab' ? '\t' : el.textContent || '';
  if (textNodes.map(value).join('') !== anchor.text || anchor.offset > anchor.text.length) return false;
  let offset = 0;
  for (const text of textNodes) {
    const length = value(text).length;
    if (offset + length <= anchor.offset) {
      offset += length;
      continue;
    }
    const left = text.parentElement!;
    const children = Array.from(left.children);
    const splitIndex = children.indexOf(text);
    const precedingText = children.slice(0, splitIndex).some(el => el.localName !== 'rPr');
    if (offset === anchor.offset && !precedingText) {
      left.before(...nodes);
      return true;
    }
    const right = left.cloneNode() as Element;
    const properties = children.find(el => el.localName === 'rPr');
    if (properties) right.append(properties.cloneNode(true));
    const split = anchor.offset - offset;
    if (split === 0) right.append(text);
    else {
      const suffix = text.cloneNode() as Element;
      for (const [part, content] of [[text, value(text).slice(0, split)], [suffix, value(text).slice(split)]] as const) {
        part.textContent = content;
        part.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
      }
      right.append(suffix);
    }
    right.append(...children.slice(splitIndex + 1));
    left.after(...nodes, right);
    return true;
  }
  paragraph.append(...nodes);
  return true;
}

export async function patchWordDocxComments(zip: JSZip, body: XMLDocument, edits: CommentEdit[],
    matched: Map<HTMLElement, Element>) {
  if (!edits.length) return true;
  const [relText, typeText] = await Promise.all([zip.file(relPath)?.async('string'), zip.file(typePath)?.async('string')]);
  if (!typeText) return false;
  const rels = xml(relText || `<Relationships xmlns="${relNS}"/>`);
  const types = xml(typeText);
  const entries = await Promise.all((Object.keys(parts) as Part[]).map(async part => {
    const target = lookupPart(rels, part)?.getAttribute('Target');
    const path = target && partPath(target);
    const source = path ? await zip.file(path)?.async('string') : undefined;
    return [part, { path, doc: source ? xml(source) : undefined }] as const;
  }));
  const loaded = Object.fromEntries(entries) as Record<Part, typeof entries[number][1]>;
  for (const [part, { path, doc }] of entries)
    if (path && doc?.documentElement.namespaceURI !== parts[part][0]) return false;
  const editor = editorForComments(loaded.comments.doc || freshPart('comments'), loaded.commentsExtended.doc,
    loaded.commentsIds.doc, loaded.commentsExtensible.doc, body);
  for (const { id, previous, thread, anchors } of edits) {
    if (thread) {
      if (!previous) {
        const assigned = editor.nextId();
        if (!editor.update(assigned, thread)) return false;
        for (const anchor of anchors || []) {
          const paragraph = matched.get(anchor.block);
          if (!paragraph || !placeAnchor(paragraph, anchor, assigned)) return false;
        }
        continue;
      }
      if (!editor.update(id, thread, previous)) return false;
      continue;
    }
    editor.remove(id);
    previous?.replies.forEach(reply => editor.remove(reply.id));
  }
  if (!updateCommentAnchors(body, editor.replyAnchors, editor.removedIds)) return false;
  let newParts = false;
  const relIds = new Set(Array.from(rels.documentElement.children, el => el.getAttribute('Id')));
  for (const [part, doc] of editor.changedParts()) {
    let path = loaded[part].path;
    if (!path) {
      let number = 0;
      let target: string;
      do {
        target = part + (number++ || '') + '.xml';
        path = 'word/' + target;
      } while (zip.file(path));
      let id = 'rIdVtron' + part;
      while (relIds.has(id)) id += 'x';
      const rel = rels.createElementNS(relNS, 'Relationship');
      rel.setAttribute('Id', id);
      rel.setAttribute('Type', parts[part][2]);
      rel.setAttribute('Target', target);
      rels.documentElement.append(rel);
      const override = types.createElementNS(typeNS, 'Override');
      override.setAttribute('PartName', '/' + path);
      override.setAttribute('ContentType', contentType(part));
      types.documentElement.append(override);
      newParts = true;
    }
    zip.file(path, serialize(doc), { createFolders: false });
  }
  if (newParts) {
    zip.file(relPath, serialize(rels), { createFolders: false });
    zip.file(typePath, serialize(types), { createFolders: false });
  }
  return true;
}

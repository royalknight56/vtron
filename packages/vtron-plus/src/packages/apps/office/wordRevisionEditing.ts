import {
  readWordBreakChange, readWordParagraphChange, readWordRunChange, wordAdjacentParagraph, wordBreakChange,
  wordParagraphAppearance, wordParagraphChange, wordRevisionBlock, wordRunChange,
  type WordBreakChange, type WordRevisionAuthor, type WordRunChange,
} from './wordRevisions';
import { applyWordRunFormat, domWordRunFormat, normalizeWordRunFormat, type WordRunFormat } from './wordRunFormat';
import { revisionNode } from './wordTracking';

const revisionAtomic = '[contenteditable="false"],[data-word-note],[data-word-picture],[data-word-page-break]';
const runFormatting = 'span,b,strong,i,em,u,s,strike,font,sub,sup';

function pruneEmptyRunWrappers(root: ParentNode) {
  for (const node of Array.from(root.querySelectorAll(runFormatting)).reverse()) {
    if (node.matches(revisionAtomic + ',[data-word-comment-end],[data-word-run-change]')) continue;
    if (Array.from(node.childNodes).every(child => child.nodeType === Node.TEXT_NODE && !child.nodeValue)) node.remove();
  }
}

function availableBlock(node?: Node | null) {
  const element = node instanceof Element ? node : node?.parentElement;
  return element?.closest<HTMLElement>(wordRevisionBlock);
}

function blockRange(block: HTMLElement, selection: Range) {
  const range = block.ownerDocument.createRange();
  range.selectNodeContents(block);
  if (block.contains(selection.startContainer)) range.setStart(selection.startContainer, selection.startOffset);
  if (block.contains(selection.endContainer)) range.setEnd(selection.endContainer, selection.endOffset);
  return range;
}

function selectedLeafBlocks(editor: HTMLElement, range: Range) {
  return Array.from(editor.querySelectorAll<HTMLElement>(wordRevisionBlock)).filter(block =>
    range.intersectsNode(block) && !block.closest('[data-word-toc],[contenteditable="false"]') && !block.querySelector(wordRevisionBlock));
}

function selectRange(range: Range) {
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

export function replaceWordBlocks(blocks: HTMLElement[], replacements: HTMLElement[]) {
  const first = blocks[0], last = blocks[blocks.length - 1];
  if (!first?.parentElement || first.parentElement !== last.parentElement) return;
  const parent = first.parentElement;
  const position = Array.from(parent.children).indexOf(first);
  const previous = first.previousElementSibling, following = last.nextElementSibling;
  const range = parent.ownerDocument.createRange();
  // Ending the range just outside the block selects its paragraph mark in
  // Blink and merges the next paragraph into the replacement.
  range.setStartBefore(first);
  range.setEnd(last, last.childNodes.length);
  selectRange(range);
  replacements.forEach(pruneEmptyRunWrappers);
  if (!document.execCommand('insertHTML', false, replacements.map(node => node.outerHTML).join(''))) return;
  const children = Array.from(parent.children);
  const result = children.slice(position, position + replacements.length) as HTMLElement[];
  if ((children[position - 1] || null) === previous && (children[position + replacements.length] || null) === following &&
      result.length === replacements.length && result.every((node, i) => node.tagName === replacements[i].tagName)) return result;
  // Reject browser normalizations that would change adjacent paragraphs.
  document.execCommand('undo');
}

function replaceFormats(pairs: { block: HTMLElement; copy: HTMLElement }[]) {
  const blocks: HTMLElement[] = [], copies: HTMLElement[] = [];
  const updated: HTMLElement[] = [];
  const flush = () => {
    if (!blocks.length) return;
    const replaced = replaceWordBlocks(blocks, copies);
    if (replaced) updated.push(...replaced);
    blocks.length = copies.length = 0;
  };
  for (const { block, copy } of pairs) {
    if (blocks.length && blocks[blocks.length - 1].nextElementSibling !== block) flush();
    blocks.push(block);
    copies.push(copy);
  }
  flush();
  return updated;
}

export function recordWordParagraphFormats(paragraphs: HTMLElement[], selection: Range | undefined, author: WordRevisionAuthor,
    edit: (block: HTMLElement) => void) {
  const pairs: { block: HTMLElement; copy: HTMLElement }[] = [];
  for (const block of paragraphs) {
    const before = wordParagraphAppearance(block);
    const copy = block.cloneNode(true) as HTMLElement;
    edit(copy);
    const after = wordParagraphAppearance(copy);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const initial = readWordParagraphChange(block)?.before || before;
    if (JSON.stringify(initial) === JSON.stringify(after)) copy.removeAttribute(wordParagraphChange);
    else copy.setAttribute(wordParagraphChange, JSON.stringify({ ...author, before: initial }));
    pairs.push({ block, copy });
  }
  return replaceStyledBlocks(pairs, paragraphs, selection);
}

// When a range is fully inside an inline element, cloneContents does not copy
// that element. Rebuild the path to the paragraph so the selection keeps links,
// run properties and any revision it was already inside.
function cloneInlineRange(range: Range, block: HTMLElement) {
  const fragment = range.cloneContents();
  if (range.collapsed) return fragment;
  let container = range.commonAncestorContainer;
  if (container.nodeType !== Node.ELEMENT_NODE) container = container.parentNode!;
  while (container !== block && block.contains(container)) {
    const wrapper = container.cloneNode();
    wrapper.appendChild(fragment);
    fragment.appendChild(wrapper);
    container = container.parentNode!;
  }
  pruneEmptyRunWrappers(fragment);
  return fragment;
}

function paragraphSlices(block: HTMLElement, range: Range) {
  const before = block.ownerDocument.createRange();
  before.selectNodeContents(block);
  before.setEnd(range.startContainer, range.startOffset);
  const after = block.ownerDocument.createRange();
  after.selectNodeContents(block);
  after.setStart(range.endContainer, range.endOffset);
  return { before: cloneInlineRange(before, block), selection: cloneInlineRange(range, block), after: cloneInlineRange(after, block) };
}

function markFormat(fragment: DocumentFragment, revision: WordRevisionAuthor,
    change: (before: WordRunFormat) => WordRunFormat) {
  const owner = fragment.ownerDocument;
  let changed = false;
  function rewrite(node: Node, format: WordRunFormat, existing?: WordRunChange, ownInsert = false): Node[] {
    if (node.nodeType === Node.TEXT_NODE && node.textContent) {
      const result = normalizeWordRunFormat(change(format));
      if (JSON.stringify(result) !== JSON.stringify(format)) changed = true;
      const original = existing?.before || format;
      const span = owner.createElement('span');
      applyWordRunFormat(span, result);
      if (!ownInsert && JSON.stringify(original) !== JSON.stringify(result))
        span.setAttribute(wordRunChange, JSON.stringify({
          ...(JSON.stringify(result) === JSON.stringify(format) && existing ? existing : revision), before: original,
        }));
      if (!span.hasAttributes()) return [node.cloneNode(true)];
      span.textContent = node.textContent;
      return [span];
    }
    if (!(node instanceof HTMLElement)) return [node.cloneNode(true)];
    if (node.matches(revisionAtomic) && !node.matches('ins[data-word-change]')) return [node.cloneNode(true)];
    if (node.matches('del[data-word-change]')) return [node.cloneNode(true)];
    const nested = domWordRunFormat(node, format);
    const prior = readWordRunChange(node) || existing;
    const inserted = ownInsert || (node.matches('ins[data-word-change]') && node.dataset.author === revision.author);
    const children = Array.from(node.childNodes).flatMap(child => rewrite(child, nested, prior, inserted));
    if (node.matches(runFormatting)) return children;
    const wrapper = node.cloneNode() as HTMLElement;
    // Links and revisions retain their structural attributes. Their direct run
    // styles now belong to the individual text runs.
    applyWordRunFormat(wrapper, {});
    wrapper.append(...children);
    return [wrapper];
  }
  const content = Array.from(fragment.childNodes).flatMap(node => rewrite(node, {}));
  return { changed, content };
}

function pointAt(block: HTMLElement, length: number, end = false): [Node, number] {
  const walk = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const size = (node as Text).length;
    if (length < size || (end && length === size)) return [node, length];
    length -= size;
  }
  return [block, block.childNodes.length];
}

function replaceStyledBlocks(pairs: { block: HTMLElement; copy: HTMLElement }[], blocks: HTMLElement[], range?: Range) {
  if (!pairs.length) return true;
  const first = blocks[0], last = blocks[blocks.length - 1];
  const start = range ? blockRange(first, range) : undefined;
  const finish = range ? blockRange(last, range) : undefined;
  const lengthBefore = (block: HTMLElement, edge: Range, end = false) => {
    const prefix = block.ownerDocument.createRange();
    prefix.selectNodeContents(block);
    prefix.setEnd(end ? edge.endContainer : edge.startContainer, end ? edge.endOffset : edge.startOffset);
    return prefix.toString().length;
  };
  const startBoundary = start && lengthBefore(first, start);
  const endBoundary = finish && lengthBefore(last, finish, true);
  const collapsed = range?.collapsed;
  const updated = replaceFormats(pairs);
  if (updated.length !== pairs.length) return false;
  if (startBoundary !== undefined && endBoundary !== undefined) {
    const current = new Map(pairs.map(({ block }, i) => [block, updated[i]]));
    const outline = first.ownerDocument.createRange();
    outline.setStart(...pointAt(current.get(first) || first, startBoundary));
    if (collapsed) outline.collapse(true);
    else outline.setEnd(...pointAt(current.get(last) || last, endBoundary, true));
    selectRange(outline);
  }
  return true;
}

export function recordWordRunFormats(editor: HTMLElement, range: Range, author: WordRevisionAuthor,
    change: (before: WordRunFormat) => WordRunFormat) {
  const pairs: { block: HTMLElement; copy: HTMLElement }[] = [];
  const blocks = selectedLeafBlocks(editor, range);
  if (!blocks.length) return false;
  for (const block of blocks) {
    const slices = paragraphSlices(block, blockRange(block, range));
    const { content, changed } = markFormat(slices.selection, author, change);
    if (!changed) continue;
    const copy = block.cloneNode() as HTMLElement;
    copy.append(slices.before, ...content, slices.after);
    pairs.push({ block, copy });
  }
  return replaceStyledBlocks(pairs, blocks, range);
}

function emptyParagraph(block: HTMLElement) {
  if (!block.hasChildNodes()) block.append(block.ownerDocument.createElement('br'));
}

function hasRevisionObjects(fragment: DocumentFragment) {
  return fragment.querySelector('ins[data-word-change],del[data-word-change],[data-word-run-change],[data-word-comment],[data-word-comment-end],[data-word-note],[data-word-page-break],[data-word-picture]');
}

// Return a range across the paragraph mark for keyboard engines whose target
// range is collapsed at a structural boundary.
export function wordParagraphDeletionRange(editor: HTMLElement, range: Range, backward: boolean) {
  const block = availableBlock(range.startContainer);
  if (!block || block === editor || !editor.contains(block) || !range.collapsed) return;
  const rest = blockRange(block, range);
  if (backward) rest.setStart(block, 0);
  else rest.setEnd(block, block.childNodes.length);
  const remainder = rest.cloneContents();
  if (remainder.textContent || remainder.querySelector('img,[data-word-tab],[data-word-note]')) return;
  const neighbor = backward ? block.previousElementSibling : wordAdjacentParagraph(block);
  if (!(neighbor instanceof HTMLElement) || !neighbor.matches(wordRevisionBlock) || neighbor.querySelector(wordRevisionBlock)) return;
  const across = range.cloneRange();
  if (backward) across.setStart(neighbor, neighbor.childNodes.length);
  else across.setEnd(neighbor, 0);
  return across;
}

export function recordWordParagraphEdit(editor: HTMLElement, range: Range, inserted: DocumentFragment[],
    author: WordRevisionAuthor, nextStyle?: string) {
  const first = availableBlock(range.startContainer), last = availableBlock(range.endContainer);
  if (!first || !last || first === editor || last === editor || !editor.contains(first) ||
      first.parentElement !== last.parentElement || first.closest('[data-word-toc]')) return false;
  const blocks: HTMLElement[] = [first];
  while (blocks[blocks.length - 1] !== last) {
    const next = wordAdjacentParagraph(blocks[blocks.length - 1]);
    if (!next) return false;
    blocks.push(next);
  }
  if (blocks.some(block => block.querySelector(wordRevisionBlock))) return false;
  if (blocks.slice(0, -1).some(block => readWordBreakChange(block))) return false;
  const insertedBoundary: WordBreakChange = { ...author, kind: 'ins' };
  const deletedBoundary: WordBreakChange = { ...author, kind: 'del' };
  const result: HTMLElement[] = [];
  let cursorOffset = 0, insertedRun = false;
  for (const [index, block] of blocks.entries()) {
    const slices = paragraphSlices(block, blockRange(block, range));
    if (hasRevisionObjects(slices.selection)) return false;
    let copy = block.cloneNode() as HTMLElement;
    const loneBreak = block.childNodes.length === 1 && block.firstElementChild?.tagName === 'BR';
    if (!loneBreak) copy.append(slices.before);
    if (!index) cursorOffset = copy.childNodes.length;
    if (!range.collapsed && slices.selection.hasChildNodes() && !loneBreak)
      copy.append(revisionNode('del', slices.selection, author.author, author.date));
    if (!index) {
      for (const [i, fragment] of inserted.entries()) {
        if (i) {
          copy.setAttribute(wordBreakChange, JSON.stringify(insertedBoundary));
          emptyParagraph(copy);
          result.push(copy);
          copy = block.cloneNode() as HTMLElement;
          if (nextStyle) {
            copy.dataset.wordStyle = nextStyle;
            delete copy.dataset.wordOutlineExplicit;
          }
          cursorOffset = 0;
        }
        insertedRun = fragment.hasChildNodes();
        if (insertedRun) {
          cursorOffset = copy.childNodes.length;
          const run = revisionNode('ins', fragment, author.author, author.date);
          run.removeAttribute('contenteditable');
          copy.append(run);
        }
      }
    }
    if (index < blocks.length - 1) copy.setAttribute(wordBreakChange, JSON.stringify(deletedBoundary));
    if (!loneBreak) copy.append(slices.after);
    emptyParagraph(copy);
    result.push(copy);
  }
  const updated = replaceWordBlocks(blocks, result);
  if (updated?.length !== result.length) return false;
  const caret = editor.ownerDocument.createRange();
  const target = updated[inserted.length - 1];
  const run = insertedRun ? target.childNodes[cursorOffset] : undefined;
  if (run) {
    caret.selectNodeContents(run);
    caret.collapse(false);
  } else caret.setStart(target, Math.min(cursorOffset, target.childNodes.length));
  caret.collapse(true);
  selectRange(caret);
  return true;
}

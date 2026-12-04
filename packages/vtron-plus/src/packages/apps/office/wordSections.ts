import { sectionLayout, wordMarginSides, type WordPageLayout } from './wordFormats';
import { pageTextCss, pageTextKinds, pageTextPair, pageTextVariantAt, pageTextVariants, type PageTextVariant } from './wordPageText';
import { wordPageFlowStyle, type WordPaper } from './wordPagination';

export function splitWordSection(editor: HTMLElement, range: Range, page: WordPageLayout, sectionStart: WordPageLayout['sectionStart']) {
  let node = range.startContainer;
  const offset = range.startOffset;
  const parent = node instanceof Element ? node : node.parentElement;
  if (parent?.closest('table,[contenteditable="false"]')) throw new Error('请将光标放在表格外的正文中');
  let current = parent?.closest<HTMLElement>('div[data-word-section]');
  if (!current || current.parentElement !== editor) {
    current = document.createElement('div');
    current.dataset.wordSection = JSON.stringify(page);
    if (node === editor) node = current;
    current.append(...Array.from(editor.childNodes));
    editor.append(current);
  }
  const tail = document.createRange();
  tail.selectNodeContents(current);
  tail.setStart(node, offset);
  const next = document.createElement('div');
  next.dataset.wordSection = JSON.stringify({
    ...page,
    sectionStart,
    linked: { header: true, footer: true },
    variants: {
      first: { ...page.variants.first, linked: { header: true, footer: true } },
      even: { ...page.variants.even, linked: { header: true, footer: true } },
    },
  });
  next.append(tail.extractContents());
  if (!current.hasChildNodes()) current.innerHTML = '<p><br></p>';
  if (!next.hasChildNodes()) next.innerHTML = '<p><br></p>';
  current.after(next);
  return next;
}

export function styleWordSections(sections: HTMLElement[]) {
  let previous: WordPageLayout | undefined;
  for (const section of sections) {
    const page = sectionLayout(section);
    for (const variant of pageTextVariants) {
      const pair = pageTextPair(page, variant);
      for (const kind of pageTextKinds) {
        if (!previous) pair.linked[kind] = false;
        else if (pair.linked[kind]) pair[kind] = { ...pageTextPair(previous, variant)[kind], distance: pair[kind].distance };
      }
    }
    const display = pageTextPair(page, pageTextVariantAt(page, 1));
    for (const kind of pageTextKinds) {
      section.dataset[kind] = display[kind].text;
      section.style.setProperty('--' + kind + '-align', display[kind].align);
      section.style.setProperty('--' + kind + '-distance', display[kind].distance / 15 + 'px');
    }
    section.dataset.wordSection = JSON.stringify(page);
    section.style.width = page.width / 15 + 'px';
    section.style.minHeight = page.height / 15 + 'px';
    section.style.padding = wordMarginSides.map((side) => Math.abs(page.margins[side]) / 15 + 'px').join(' ');
    section.style.setProperty('--section-left', page.margins.left / 15 + 'px');
    section.style.setProperty('--section-right', page.margins.right / 15 + 'px');
    for (const [name, value] of Object.entries(wordPageFlowStyle(page))) section.style.setProperty(name, value);
    previous = page;
  }
}

export function sectionPrintCss(sections: HTMLElement[], fallback: WordPageLayout, papers?: WordPaper[]) {
  function dimensions(page: WordPageLayout) {
    const margins = wordMarginSides.map((side) => Math.abs(page.margins[side]) / 20 + 'pt').join(' ');
    return `size:${page.width / 20}pt ${page.height / 20}pt;margin:${margins};`;
  }
  function textRules(page: WordPageLayout, variant: PageTextVariant) {
    const pair = pageTextPair(page, variant);
    return pageTextKinds.map((kind) => {
      const vertical = kind === 'header' ? 'top' : 'bottom';
      const reset = variant === 'default' ? '' : ['left', 'center', 'right']
        .map(align => `@${vertical}-${align}{content:none}`).join('');
      return reset + pageTextCss(kind, pair[kind]);
    }).join('');
  }
  function rules(name: string, page: WordPageLayout, first: number, count: number) {
    let css = `@page ${name}{${dimensions(page)}${textRules(page, 'default')}}`;
    if (page.differentOddEven) {
      // Chrome's :left/:right follow the document, while Word's parity restarts per section.
      css += `@page ${name}${first % 2 ? ':left' : ':right'}{${textRules(page, 'even')}}`;
    }
    if (page.differentFirstPage) {
      const selector = first === 1 ? ':first' : count <= 2 ? (first % 2 ? ':right' : ':left') : ':first';
      css += `@page ${name}${selector}{${textRules(page, 'first')}}`;
    }
    return css;
  }
  if (!sections.length) return rules('', fallback, 1, papers?.length || Infinity);
  const plans = new Map<HTMLElement, { first: number; count: number }>();
  const blanks = new Set(papers?.flatMap(paper => paper.blankBefore ?? []));
  papers?.forEach((paper, index) => {
    if (!paper.section || paper.blankBefore !== undefined) return;
    const entry = plans.get(paper.section);
    if (entry) entry.count++;
    else plans.set(paper.section, { first: index + 1, count: 1 });
  });
  let previousRule = '',
    name = '';
  const css = sections
    .map((section, i) => {
      const page = sectionLayout(section);
      const geometry = dimensions(page) + textRules(page, 'default');
      const continuous = i > 0 && page.sectionStart === 'continuous' && previousRule === geometry
        && !page.differentFirstPage && !page.differentOddEven;
      if (!continuous) name = 'wordSection' + i;
      const before =
        i === 0 || continuous
          ? 'auto'
          : !papers && page.sectionStart === 'oddPage'
            ? 'right'
            : !papers && page.sectionStart === 'evenPage'
              ? 'left'
              : 'page';
      previousRule = geometry;
      const plan = plans.get(section);
      const blank = blanks.has(i)
        ? `@page wordBlank${i}{${dimensions(sectionLayout(sections[i - 1]))}}` +
          `@media print{body>aside[data-word-blank-before="${i}"]{page:wordBlank${i};height:1px;break-before:page;break-after:page}}`
        : '';
      return (
        blank +
        (continuous ? '' : rules(name, page, plan?.first ?? 1, plan?.count ?? Infinity)) +
        `@media print{body>div[data-word-section]:nth-of-type(${i + 1}){page:${name};break-before:${before}}}`
      );
    })
    .join('');
  // Keep trailing notes and the final page-break sentinel on the last section's paper.
  return css + `@media print{body>aside[data-word-note-list],body::after{page:${name}}}`;
}

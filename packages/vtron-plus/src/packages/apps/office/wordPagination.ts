import { sectionLayout, type WordPageLayout } from './wordFormats';
import { pageTextPair, pageTextVariantAt, type PageTextPair, type PageTextVariant } from './wordPageText';

export const wordPageGap = 18;

export function sharesWordPageFlow(sections: HTMLElement[]) {
  if (sections.length < 2) return false;
  const first = sectionLayout(sections[0]);
  const setup = (layout: WordPageLayout) => JSON.stringify(
    [layout.width, layout.height, layout.margins, layout.header, layout.footer]
  );
  const geometry = setup(first);
  return sections.every((section, index) => {
    const layout = sectionLayout(section);
    return (index === 0 || layout.sectionStart === 'continuous') &&
      !layout.differentFirstPage && !layout.differentOddEven && setup(layout) === geometry;
  });
}

export function wordPageFlowStyle(layout: WordPageLayout) {
  const top = Math.abs(layout.margins.top);
  const bottom = Math.abs(layout.margins.bottom);
  return {
    '--word-page-content-height': Math.max(1, (layout.height - top - bottom) / 15) + 'px',
    '--word-page-row-gap': (top + bottom) / 15 + wordPageGap + 'px',
  };
}

export interface WordPaper {
  left: number;
  top: number;
  width: number;
  height: number;
  layout: WordPageLayout;
  text: PageTextPair;
  variant: PageTextVariant;
  section?: HTMLElement;
  blankBefore?: number;
}

export function markTerminalPageBreak(root: HTMLElement) {
  let last: Node | null = root;
  while (last?.hasChildNodes()) {
    last = last.lastChild;
    while (last?.nodeType === Node.TEXT_NODE && !last.textContent?.trim()) last = last.previousSibling;
  }
  root.toggleAttribute('data-word-terminal-break', last instanceof Element && last.hasAttribute('data-word-page-break'));
}

export function measureWordPapers(article: HTMLElement, sections: HTMLElement[], layout: WordPageLayout, scale: number) {
  const origin = article.getBoundingClientRect();
  const groups = sections.length
    ? sections.map(section => ({ box: section, layout: sectionLayout(section), section }))
    : [{ box: article, layout, section: undefined }];
  const sizes = groups.map(group => group.box.getBoundingClientRect());
  const papers: WordPaper[] = [];
  // Compute section offsets from fragment heights. Measuring between margin writes
  // would force a separate browser reflow for each section.
  let top = 0;
  groups.forEach((group, index) => {
    const { section, layout: page } = group;
    const width = page.width / 15;
    const height = page.height / 15;
    const step = height + wordPageGap;
    const rect = sizes[index];
    const left = (rect.left - origin.left) / scale;
    const count = Math.max(1, Math.round((rect.height / scale + wordPageGap) / step));
    const requiresOdd = page.sectionStart === 'oddPage';
    const requiresEven = page.sectionStart === 'evenPage';
    const isNextOdd = papers.length % 2 === 0;
    const needsBlank = !!index && ((requiresOdd && !isNextOdd) || (requiresEven && isNextOdd));
    const blankHeight = needsBlank ? papers[papers.length - 1].height + wordPageGap : 0;
    if (section) {
      const marginTop = blankHeight ? blankHeight + 'px' : '';
      if (section.style.marginTop !== marginTop) section.style.marginTop = marginTop;
    }
    if (needsBlank) {
      const previous = papers[papers.length - 1];
      papers.push({ ...previous, top, blankBefore: index });
      top += blankHeight;
    }
    for (let i = 0; i < count; i++) {
      const variant = pageTextVariantAt(page, i + 1);
      papers.push({ left, top: top + i * step, width, height, layout: page, section, variant, text: pageTextPair(page, variant) });
    }
    top += count * step;
  });
  return papers;
}

export function findWordPaper(papers: WordPaper[], y: number) {
  let low = 0;
  let high = papers.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (papers[mid].top <= y + 1) low = mid + 1;
    else high = mid;
  }
  return Math.max(0, low - 1);
}

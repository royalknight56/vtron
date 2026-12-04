type Match = [number, number];

// Exact alignments bound the text edits. Use a matrix for small regions and
// split large regions at unique shared entries before comparing their gaps.
export function wordSequenceMatches(before: readonly string[], after: readonly string[]) {
  const matches: Match[] = [];
  function align(a: number, endA: number, b: number, endB: number) {
    while (a < endA && b < endB && before[a] === after[b]) matches.push([a++, b++]);
    let lastA = endA, lastB = endB;
    while (lastA > a && lastB > b && before[lastA - 1] === after[lastB - 1]) {
      lastA--;
      lastB--;
    }
    const height = lastA - a, width = lastB - b;
    if (height && width) {
      if (height * width <= 350_000) {
        const stride = width + 1;
        const lengths = new Uint32Array((height + 1) * stride);
        for (let i = height - 1; i >= 0; i--) {
          for (let j = width - 1; j >= 0; j--) {
            const index = i * stride + j;
            lengths[index] = before[a + i] === after[b + j] ? 1 + lengths[index + stride + 1]
              : Math.max(lengths[index + stride], lengths[index + 1]);
          }
        }
        let i = 0, j = 0;
        while (i < height && j < width) {
          if (before[a + i] === after[b + j]) matches.push([a + i++, b + j++]);
          else if (lengths[(i + 1) * stride + j] >= lengths[i * stride + j + 1]) i++;
          else j++;
        }
      } else {
        const occurrences = (values: readonly string[], from: number, to: number) => {
          const map = new Map<string, number>();
          for (let i = from; i < to; i++) map.set(values[i], map.has(values[i]) ? -1 : i);
          return map;
        };
        const list = occurrences(before, a, lastA);
        const unique = occurrences(after, b, lastB);
        const anchors: Match[] = [];
        for (const [key, i] of list) {
          const j = unique.get(key) ?? -1;
          if (i >= 0 && j >= 0) anchors.push([i, j]);
        }
        const chain = increasingMatches(anchors);
        for (const [i, j] of chain) {
          align(a, i, b, j);
          matches.push([i, j]);
          a = i + 1;
          b = j + 1;
        }
        if (chain.length) align(a, lastA, b, lastB);
      }
    }
    for (let i = lastA, j = lastB; i < endA; i++, j++) matches.push([i, j]);
  }
  align(0, before.length, 0, after.length);
  return matches;
}

function increasingMatches(points: Match[]) {
  const tails: number[] = [];
  const parents = new Int32Array(points.length).fill(-1);
  for (let i = 0; i < points.length; i++) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (points[tails[mid]][1] < points[i][1]) lo = mid + 1;
      else hi = mid;
    }
    if (lo) parents[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const result: Match[] = [];
  for (let i = tails[tails.length - 1]; i >= 0; i = parents[i]) result.push(points[i]);
  return result.reverse();
}

export function forWordSequenceMatches<T, U>(
  before: readonly T[], after: readonly U[], matches: readonly Match[],
  gap: (before: T[], after: U[]) => void, match: (before: T, after: U) => void
) {
  let a = 0, b = 0;
  for (const [i, j] of matches) {
    if (i !== a || j !== b) gap(before.slice(a, i), after.slice(b, j));
    match(before[i], after[j]);
    a = i + 1;
    b = j + 1;
  }
  if (a !== before.length || b !== after.length) gap(before.slice(a), after.slice(b));
}

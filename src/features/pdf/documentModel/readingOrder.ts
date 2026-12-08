export interface RawPositionedTextItem {
  str: string;
  dir: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontName: string;
}

export interface OrderedPageItem {
  column: number;
  raw: RawPositionedTextItem;
}

/**
 * Gap-based column detection on x-intervals:
 * 1. Find vertical gutter(s) across the page where minimal text crosses.
 * 2. Items spanning a gutter (full-width titles/abstracts) keep vertical position;
 *    column items sort column-by-column left-to-right, and top-to-bottom within each column.
 */
export function orderPageItemsIntoReadingOrder(
  items: RawPositionedTextItem[],
  pageWidth: number,
): OrderedPageItem[] {
  const nonEmpty = items.filter((it) => it.str.trim().length > 0);
  if (nonEmpty.length === 0) {
    return [];
  }

  const gutters = detectColumnGutters(nonEmpty, pageWidth);
  if (gutters.length === 0) {
    const single = nonEmpty.map((raw) => ({ column: 0, raw }));
    single.sort((a, b) => compareByVisualLine(a.raw, b.raw));
    return single;
  }

  const assigned: OrderedPageItem[] = nonEmpty.map((raw) => {
    const left = raw.x;
    const right = raw.x + raw.w;
    const spansGutter = gutters.some((gx) => left < gx - 8 && right > gx + 8);
    if (spansGutter) {
      return { column: -1, raw };
    }
    const center = raw.x + raw.w / 2;
    let col = 0;
    for (const gx of gutters) {
      if (center >= gx) {
        col += 1;
      }
    }
    return { column: col, raw };
  });

  // Partition into vertical bands separated by full-width items (column === -1)
  // so titles/abstracts above columns appear before column 0, and full-width figures/notes below appear after.
  const fullWidthY = assigned
    .filter((it) => it.column === -1)
    .map((it) => it.raw.y)
    .sort((a, b) => a - b);

  const bandOf = (y: number): number => {
    let band = 0;
    for (const fy of fullWidthY) {
      if (y > fy + 4) {
        band += 1;
      }
    }
    return band;
  };

  assigned.sort((a, b) => {
    if (a.column === -1 && b.column === -1) {
      return compareByVisualLine(a.raw, b.raw);
    }
    if (a.column === -1 || b.column === -1) {
      return a.raw.y - b.raw.y;
    }
    const bandA = bandOf(a.raw.y);
    const bandB = bandOf(b.raw.y);
    if (bandA !== bandB) {
      return bandA - bandB;
    }
    if (a.column !== b.column) {
      return a.column - b.column;
    }
    return compareByVisualLine(a.raw, b.raw);
  });

  return assigned;
}

function compareByVisualLine(
  a: RawPositionedTextItem,
  b: RawPositionedTextItem,
): number {
  const lineTolerance = Math.min(a.h, b.h) * 0.45 || 3;
  if (Math.abs(a.y - b.y) <= lineTolerance) {
    return a.x - b.x;
  }
  return a.y - b.y;
}

function detectColumnGutters(
  items: RawPositionedTextItem[],
  pageWidth: number,
): number[] {
  if (items.length < 12 || pageWidth <= 0) {
    return [];
  }

  // Probe candidate vertical gutters across the interior of the page.
  const step = 6;
  const minX = pageWidth * 0.25;
  const maxX = pageWidth * 0.75;
  const candidates: Array<{ x: number; score: number }> = [];

  for (let probe = minX; probe <= maxX; probe += step) {
    let leftCount = 0;
    let rightCount = 0;
    let crossCount = 0;

    for (const item of items) {
      const rightEdge = item.x + item.w;
      if (rightEdge <= probe - 4) {
        leftCount += 1;
      } else if (item.x >= probe + 4) {
        rightCount += 1;
      } else {
        crossCount += 1;
      }
    }

    const total = leftCount + rightCount + crossCount;
    if (leftCount >= 5 && rightCount >= 5 && crossCount / total < 0.12) {
      candidates.push({ x: probe, score: Math.min(leftCount, rightCount) - crossCount * 2 });
    }
  }

  if (candidates.length === 0) {
    return [];
  }

  // Cluster adjacent gutter probes (e.g. a 24pt center gutter) and pick the peak per gutter.
  candidates.sort((a, b) => a.x - b.x);
  const gutters: number[] = [];
  let cluster: Array<{ x: number; score: number }> = [candidates[0]];

  for (let i = 1; i < candidates.length; i += 1) {
    if (candidates[i].x - candidates[i - 1].x <= 32) {
      cluster.push(candidates[i]);
    } else {
      gutters.push(pickPeak(cluster));
      cluster = [candidates[i]];
    }
  }
  gutters.push(pickPeak(cluster));

  // Keep at most 2 gutters (up to 3 columns) to avoid noisy splits on tables.
  return gutters.slice(0, 2);
}

function pickPeak(cluster: Array<{ x: number; score: number }>): number {
  let best = cluster[0];
  for (const item of cluster) {
    if (item.score > best.score) {
      best = item;
    }
  }
  return best.x;
}


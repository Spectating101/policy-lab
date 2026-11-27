function groupByMeter(intervals) {
  const groups = new Map();
  intervals.forEach((row, index) => {
    const key = JSON.stringify([row.meter_id || null, row.site_id || null]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ start: Date.parse(row.window_start), end: Date.parse(row.window_end), index });
  });
  return groups;
}

// Compare closed intervals within one meter/site. Adjacent intervals do not overlap.
// Independent channels must use distinct meter identities before normalization.
// Point readings (start == end) are skipped here; see pointReadingsInsideIntervals.
export function overlappingIntervalIndexes(intervals) {
  const groups = groupByMeter(intervals);
  const overlaps = [];
  for (const rows of groups.values()) {
    const seen = new Set();
    rows.sort((a, b) => a.start - b.start || a.end - b.end);
    let latestEnd = -Infinity;
    for (const row of rows) {
      const identity = JSON.stringify([row.start, row.end]);
      if (seen.has(identity) || (row.start < row.end && row.start < latestEnd)) overlaps.push(row.index);
      seen.add(identity);
      latestEnd = Math.max(latestEnd, row.end);
    }
  }
  return overlaps.sort((a, b) => a - b);
}

// Point readings strictly inside a longer window on the same meter/site. The
// reading may already be counted in that window, so it needs review; a point
// on a window's boundary is adjacent, not inside.
export function pointReadingsInsideIntervals(intervals) {
  const flagged = [];
  for (const rows of groupByMeter(intervals).values()) {
    const windows = rows.filter((row) => row.start < row.end);
    for (const row of rows) {
      if (row.start === row.end && windows.some((w) => w.start < row.start && row.start < w.end)) flagged.push(row.index);
    }
  }
  return flagged.sort((a, b) => a - b);
}

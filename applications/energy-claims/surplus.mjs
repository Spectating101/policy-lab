/**
 * The surplus-spend measurement, on its own: how much more a meter used than usual while energy was spare.
 * No imports and no Node APIs, so the engine, the command line and the web page run this same file.
 *
 * Row: { period: 'YYYY-MM-DDTHH' in UTC, spare_wh, used_wh } in whole Wh. spare_wh > 0 marks a spare hour.
 */
export const USUAL_DAYS = 10;
export const USUAL_LOOKBACK_DAYS = 60;
export const COIN_FACTOR_PPM = 952380;
export const BEFORE_DAYS = 28;
export const MIN_HOMES = Object.freeze({ offered: 10, comparison: 20 });
const DAY = 86_400_000;
const HOUR = 3_600_000;
const hourOf = (ms) => new Date(ms).toISOString().slice(0, 13);
const msOf = (period) => Date.parse(`${period}:00:00Z`);

/**
 * What the meter usually records at this hour: the average, rounded up, of the ten most recent days on which
 * that hour had no spare energy, looking back at most 60 days. `record` maps every UTC hour to its row.
 * Returns whole Wh, null when the record is too young or too full of spare hours to say, or { missing }.
 */
export function usualUse(period, record, recordStart) {
  let sum = 0;
  let found = 0;
  const at = msOf(period);
  for (let back = 1; back <= USUAL_LOOKBACK_DAYS && found < USUAL_DAYS; back += 1) {
    const key = hourOf(at - back * DAY);
    if (key.slice(0, 10) < recordStart) return null;
    const row = record.get(key);
    if (!row) return { missing: key };
    if (row.spare_wh === 0) { sum += row.used_wh; found += 1; }
  }
  return found === USUAL_DAYS ? Math.ceil(sum / USUAL_DAYS) : null;
}

/**
 * Extra use in the spare hours of `rows`, added up over each calendar month with shortfalls taken off.
 * A month below zero counts as zero. Each month: { hours, used_wh, usual_wh, net_wh, unknown_hours }.
 */
export function measureExtra(rows, record, recordStart) {
  const months = new Map();
  let usualWh = 0;
  let unknownHours = 0;
  for (const row of rows) {
    if (row.spare_wh === 0) continue;
    const name = row.period.slice(0, 7);
    if (!months.has(name)) months.set(name, { month: name, hours: 0, used_wh: 0, usual_wh: 0, net_wh: 0, unknown_hours: 0 });
    const month = months.get(name);
    const usual = usualUse(row.period, record, recordStart);
    if (usual === null) { unknownHours += 1; month.unknown_hours += 1; continue; }
    if (typeof usual === 'object') return { missing: usual.missing, months: [], matchedWh: 0, usualWh: 0, unknownHours };
    const change = row.used_wh - usual;
    usualWh += Math.min(usual, row.used_wh);
    month.hours += 1;
    month.used_wh += row.used_wh;
    month.usual_wh += usual;
    month.net_wh += change < 0 ? change
      : Math.max(0, Math.min(row.spare_wh - (row.spare_already_wh ?? 0), change - (row.used_already_wh ?? 0)));
  }
  const list = [...months.values()];
  return { missing: null, months: list, matchedWh: list.reduce((sum, m) => sum + Math.max(0, m.net_wh), 0), usualWh, unknownHours };
}

/** Whole coins for an amount of extra use, rounded down. */
export const coinsFor = (wh, factorPpm = COIN_FACTOR_PPM) => Number((BigInt(wh) * BigInt(factorPpm)) / 1_000_000_000n);

/**
 * The same sum on days when nothing was spare. The real pattern of spare hours is moved by 1 to 14 days either
 * way, real spare hours are left out, and the answer should be about zero. How far it strays from zero is how
 * far chance alone moves this meter. `rows` is every UTC hour from the first day of the record, none missing,
 * and `from` is the index of the first claimed hour. Same arithmetic as measureExtra, on plain arrays because
 * it runs 28 times. Each run: { shift_days, hours, net_wh, usual_wh, used_wh, paid_wh }.
 */
export function blankRuns(rows, from = 0, { maxShift = 14, minHours = 20 } = {}) {
  const n = rows.length;
  const used = rows.map((row) => row.used_wh);
  const spare = rows.map((row) => row.spare_wh > 0);
  let months = 0;
  const month = rows.map((row, i) => (i && row.period.slice(0, 7) !== rows[i - 1].period.slice(0, 7) ? (months += 1) : months));
  const runs = [];
  for (let size = 1; size <= maxShift; size += 1) for (const shift of [-size, size]) {
    // Blank hours play the part of spare hours; real ones are kept out of "usual" as before.
    const blank = (i) => { const j = i - shift * 24; return i >= from && !spare[i] && j >= from && j < n && spare[j]; };
    const taken = rows.map((row, i) => spare[i] || blank(i));
    const net = new Array(months + 1).fill(0);
    const run = { shift_days: shift, hours: 0, net_wh: 0, usual_wh: 0, used_wh: 0, paid_wh: 0 };
    for (let i = from; i < n; i += 1) {
      if (spare[i] || !taken[i]) continue;
      let sum = 0;
      let found = 0;
      for (let back = 1, j = i - 24; back <= USUAL_LOOKBACK_DAYS && found < USUAL_DAYS && j >= 0; back += 1, j -= 24) if (!taken[j]) { sum += used[j]; found += 1; }
      if (found < USUAL_DAYS) continue;
      const usual = Math.ceil(sum / USUAL_DAYS);
      run.hours += 1; run.used_wh += used[i]; run.usual_wh += usual; run.net_wh += used[i] - usual; net[month[i]] += used[i] - usual;
    }
    if (run.hours < minHours) continue;
    run.paid_wh = net.reduce((total, wh) => total + Math.max(0, wh), 0);
    runs.push(run);
  }
  return runs;
}

const slotOf = (period) => { const at = new Date(msOf(period)); return (at.getUTCDay() % 6 === 0 ? 24 : 0) + at.getUTCHours(); };

/**
 * The hours before anyone was offered spare energy: from the start of the record to the day of its first spare
 * hour. Returns { hours, days }.
 */
export function beforeOffers(record, recordStart) {
  const periods = [...record.keys()].filter((period) => period.slice(0, 10) >= recordStart).sort();
  const first = periods.find((period) => record.get(period).spare_wh > 0);
  const hours = first ? periods.filter((period) => period.slice(0, 10) < first.slice(0, 10)) : [];
  return { hours, days: Math.floor(hours.length / 24) };
}

/**
 * Extra use, held to a comparison group that got no offer. A meter's own recent days are a poor "usual" for people,
 * because their ordinary use can fall once they are in a scheme, and then the same use in a spare hour looks extra.
 * So usual is also worked out a second way: what the comparison group used in the same hour, times how the two
 * groups compared at that hour of the day before any offer (weekdays and weekends apart, UTC). Each month counts
 * the SMALLER of the two answers. `others` maps every UTC hour of the record to the comparison group's Wh.
 * Returns what measureExtra returns, with own_net_wh and group_net_wh in each month, or { problem }.
 */
export function measureAgainstGroup(rows, record, recordStart, others) {
  const own = measureExtra(rows, record, recordStart);
  if (own.missing) return own;
  const before = beforeOffers(record, recordStart);
  if (before.days < BEFORE_DAYS) return { problem: `The record needs at least ${BEFORE_DAYS} whole days before the first spare hour, and has ${before.days}.` };
  const mine = new Array(48).fill(0);
  const theirs = new Array(48).fill(0);
  for (const period of before.hours) {
    if (!others.has(period)) return { problem: `The comparison group has no reading for ${period}.` };
    mine[slotOf(period)] += record.get(period).used_wh;
    theirs[slotOf(period)] += others.get(period);
  }
  const sums = new Map(own.months.map((month) => [month.month, new Array(48).fill(0)]));
  for (const row of rows) {
    if (row.spare_wh === 0 || usualUse(row.period, record, recordStart) === null) continue;
    if (!others.has(row.period)) return { problem: `The comparison group has no reading for ${row.period}.` };
    sums.get(row.period.slice(0, 7))[slotOf(row.period)] += others.get(row.period);
  }
  const months = [];
  for (const month of own.months) {
    let usual = 0n;
    for (const [slot, wh] of sums.get(month.month).entries()) {
      if (wh === 0) continue;
      if (theirs[slot] === 0) return { problem: 'The comparison group used nothing at one of these hours before the offers, so it cannot be compared.' };
      usual += (BigInt(wh) * BigInt(mine[slot]) + BigInt(theirs[slot]) - 1n) / BigInt(theirs[slot]);
    }
    const groupNet = month.used_wh - Number(usual);
    const smaller = groupNet < month.net_wh;
    months.push({ ...month, usual_wh: smaller ? Number(usual) : month.usual_wh, net_wh: smaller ? groupNet : month.net_wh, own_net_wh: month.net_wh, group_net_wh: groupNet });
  }
  return { ...own, months, matchedWh: months.reduce((sum, month) => sum + Math.max(0, month.net_wh), 0), before_days: before.days };
}

/**
 * Would other homes like these have given the same answer? Redraws the homes on both sides `draws` times and does
 * the measureAgainstGroup sum each time, on plain arrays. `mine` and `theirs` hold one array of Wh per home, in
 * step with `rows` (every hour from the start of the record). Returns the extra shares, sorted, and how many were
 * above zero. The draws are the same every time for the same file.
 */
export function redrawHomes(rows, from, recordStart, mine, theirs, draws = 200) {
  const record = new Map(rows.map((row) => [row.period, row]));
  const before = new Set(beforeOffers(record, recordStart).hours);
  const slot = rows.map((row) => slotOf(row.period));
  const names = [...new Set(rows.slice(from).map((row) => row.period.slice(0, 7)))];
  const cells = names.length * 48;
  const judged = [];
  const weight = names.map(() => new Float64Array(rows.length));
  for (let i = from; i < rows.length; i += 1) {
    if (rows[i].spare_wh === 0) continue;
    const days = [];
    for (let back = 1, j = i - 24; back <= USUAL_LOOKBACK_DAYS && days.length < USUAL_DAYS && j >= 0; back += 1, j -= 24) if (rows[j].spare_wh === 0) days.push(j);
    if (days.length < USUAL_DAYS) continue;
    const m = names.indexOf(rows[i].period.slice(0, 7));
    judged.push([i, m]);
    for (const j of days) weight[m][j] += 1 / USUAL_DAYS;
  }
  const early = rows.map((row, i) => i).filter((i) => before.has(rows[i].period));
  const homeSums = (use, wantOwn) => {
    const sums = { before: new Float64Array(48), at: new Float64Array(cells), used: new Float64Array(names.length), own: new Float64Array(names.length) };
    for (const i of early) sums.before[slot[i]] += use[i];
    for (const [i, m] of judged) { sums.at[m * 48 + slot[i]] += use[i]; sums.used[m] += use[i]; }
    if (wantOwn) weight.forEach((w, m) => { for (let i = 0; i < w.length; i += 1) if (w[i]) sums.own[m] += w[i] * use[i]; });
    return sums;
  };
  const a = mine.map((use) => homeSums(use, true));
  const b = theirs.map((use) => homeSums(use, false));
  let seed = 20261225;
  const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const add = (total, part) => { for (let i = 0; i < part.length; i += 1) total[i] += part[i]; };
  const shares = [];
  let above = 0;
  for (let draw = 0; draw < draws; draw += 1) {
    const A = { before: new Float64Array(48), used: new Float64Array(names.length), own: new Float64Array(names.length) };
    const B = { before: new Float64Array(48), at: new Float64Array(cells) };
    for (let k = 0; k < a.length; k += 1) { const home = a[Math.floor(random() * a.length)]; for (const key of ['before', 'used', 'own']) add(A[key], home[key]); }
    for (let k = 0; k < b.length; k += 1) { const home = b[Math.floor(random() * b.length)]; for (const key of ['before', 'at']) add(B[key], home[key]); }
    let net = 0;
    let used = 0;
    for (let m = 0; m < names.length; m += 1) {
      let usual = 0;
      for (let s = 0; s < 48; s += 1) if (B.at[m * 48 + s]) usual += (B.at[m * 48 + s] * A.before[s]) / Math.max(B.before[s], 1);
      net += A.used[m] - Math.max(usual, A.own[m]);
      used += A.used[m];
    }
    if (net > 0) above += 1;
    shares.push(used - net > 0 ? net / (used - net) : 0);
  }
  return { shares: shares.sort((x, y) => x - y), above, draws };
}

const fail = (message) => { throw new Error(message); };
const cells = (line) => line.split(',').map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').trim());
const STAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.0+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/**
 * Read a meter file: `timestamp,spare_kwh,home 1,home 2,...` with one column of kWh for each home or machine.
 * Use a `spare` column of 1 and 0 instead when you know when power was spare but not how much. Homes with a
 * missing reading are left out and named. Returns UTC-hour rows for all homes added together, and `each`: the
 * hourly Wh of every home kept. With { comparison: true } the file has no spare column and none is allowed.
 */
export function readMeterCsv(text, { comparison = false } = {}) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  if (lines.length < 2) fail('The file needs a header row and readings under it.');
  const header = cells(lines[0]);
  const lower = header.map((name) => name.toLowerCase());
  const at = lower.indexOf('timestamp');
  if (at < 0) fail('The first row must name a "timestamp" column.');
  const amount = lower.indexOf('spare_kwh');
  const flag = lower.indexOf('spare');
  if (comparison) { if (amount >= 0 || flag >= 0) fail('The comparison file must not have a spare column: these homes got no offer.'); } else if ((amount < 0) === (flag < 0)) fail('The first row must name one spare column: "spare_kwh" (how much was spare) or "spare" (1 or 0).');
  const homes = header.map((name, i) => ({ name: name || `column ${i + 1}`, i })).filter(({ i }) => i !== at && i !== amount && i !== flag);
  if (!homes.length) fail('Add at least one column of kWh readings, one for each home or machine.');
  if (new Set(homes.map((home) => home.name)).size !== homes.length) fail('Two columns have the same name.');
  const gaps = new Map();
  const readings = [];
  const seen = new Set();
  for (let n = 1; n < lines.length; n += 1) {
    if (!lines[n].trim()) fail(`Row ${n + 1} is empty.`);
    const row = cells(lines[n]);
    if (row.length !== header.length) fail(`Row ${n + 1} has ${row.length} columns, and the first row has ${header.length}.`);
    if (!STAMP.test(row[at])) fail(`Row ${n + 1}: write the time like 2026-05-01T13:00Z, or with an offset such as +01:00.`);
    const ms = Date.parse(row[at].replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (Number.isNaN(ms)) fail(`Row ${n + 1}: ${row[at]} is not a real time.`);
    if (seen.has(ms)) fail(`Row ${n + 1}: ${row[at]} appears twice.`);
    seen.add(ms);
    const number = (cell, what) => { const value = cell === '' ? NaN : Number(cell); if (!Number.isFinite(value) || value < 0) fail(`Row ${n + 1}: ${what} must be zero or more.`); return value; };
    let spare;
    if (comparison) spare = 0;
    else if (amount >= 0) spare = number(row[amount], 'spare_kwh');
    else { if (row[flag] !== '0' && row[flag] !== '1') fail(`Row ${n + 1}: spare must be 1 or 0.`); spare = row[flag] === '1'; }
    const use = homes.map(({ name, i }) => { if (row[i] === '') { gaps.set(name, (gaps.get(name) ?? 0) + 1); return null; } return number(row[i], name); });
    readings.push({ ms, n: n + 1, spare, use });
  }
  const kept = homes.map((home, k) => k).filter((k) => !gaps.has(homes[k].name));
  if (!kept.length) fail('Every home has missing readings, so none can be measured.');
  readings.sort((a, b) => a.ms - b.ms);
  let step = HOUR;
  for (let k = 1; k < readings.length; k += 1) step = Math.min(step, readings[k].ms - readings[k - 1].ms);
  if (HOUR % step) fail('Readings must be hourly, or split each hour evenly (30, 15, 10 or 5 minutes).');
  const per = HOUR / step;
  const hours = new Map();
  for (const { ms, n, spare, use } of readings) {
    if (ms % step) fail(`Row ${n}: readings must start on the hour or on an even part of it.`);
    const period = hourOf(ms);
    const hour = hours.get(period) ?? { period, count: 0, spare: 0, flagged: false, used: 0, usedFlagged: 0, each: new Array(kept.length).fill(0) };
    const total = kept.reduce((sum, k) => sum + use[k], 0);
    hour.count += 1; hour.used += total;
    kept.forEach((k, i) => { hour.each[i] += use[k] * 1000; });
    if (spare === true) { hour.flagged = true; hour.usedFlagged += total; } else if (spare !== false) hour.spare += spare;
    hours.set(period, hour);
  }
  const wh = (kwh) => { const value = Math.floor(kwh * 1000 + 1e-6); if (!Number.isSafeInteger(value)) fail('A reading is too large.'); return value; };
  const rows = [];
  let expected = null;
  for (const hour of hours.values()) {
    if (expected !== null && hour.period !== hourOf(expected)) fail(`There is no reading for ${hourOf(expected).replace('T', ' ')}:00 UTC. Every hour is needed.`);
    expected = msOf(hour.period) + HOUR;
    const edge = rows.length === 0 || rows.length === hours.size - 1;
    if (hour.count !== per && !edge) fail(`Part of the hour ${hour.period.replace('T', ' ')}:00 UTC is missing.`);
    // With only a flag, the spare amount is not known, so it counts as whatever was used while it was on.
    rows.push({ period: hour.period, each: hour.each, spare_wh: amount >= 0 ? wh(hour.spare) : hour.flagged ? Math.max(1, wh(hour.usedFlagged)) : 0, used_wh: wh(hour.used), whole: hour.count === per });
  }
  while (rows.length && !rows[0].whole) rows.shift();
  while (rows.length && !rows.at(-1).whole) rows.pop();
  return { rows: rows.map(({ whole, each, ...row }) => row), each: kept.map((k, i) => rows.map((row) => row.each[i])), homes: kept.map((k) => homes[k].name), left_out: [...gaps].map(([name, missing]) => ({ name, missing })),
    interval_minutes: step / 60_000, spare_known: comparison ? null : amount >= 0 ? 'amount' : 'times' };
}

/**
 * The part of a record that can be claimed: every whole UTC calendar month in it, and the hours before.
 * `from` ('YYYY-MM') claims that month and later only, with the earlier months as history.
 */
export function claimPeriod(rows, from = null) {
  if (!rows.length) fail('The file has no whole hours.');
  if (from !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(from)) fail('Write the first month to claim like 2026-05.');
  let first = rows.findIndex((row) => row.period.endsWith('-01T00') && (from === null || row.period.slice(0, 7) === from));
  let last = rows.length;
  while (last > 0 && !hourOf(msOf(rows[last - 1].period) + HOUR).endsWith('-01T00')) last -= 1;
  if (from !== null && (first < 0 || last <= first)) fail(`The file does not hold the whole of ${from} (UTC).`);
  if (first < 0 || last <= first) fail('The file must contain at least one whole calendar month (UTC), from the 1st to the last day.');
  // The record starts on its first whole day.
  let begin = rows.findIndex((row) => row.period.endsWith('T00'));
  if (begin > first) begin = first;
  return { start_day: rows[first].period.slice(0, 10), end_day: hourOf(msOf(rows[last - 1].period) + HOUR).slice(0, 10), record_start_day: rows[begin].period.slice(0, 10),
    hours: rows.slice(first, last), history: rows.slice(begin, first) };
}

/** Below this share of use, "usual" is too small for a fall in it to matter: a machine that is normally off. */
export const NORMALLY_OFF = 0.01;
export const needsComparison = (months) => {
  const sum = (key) => months.reduce((total, month) => total + month[key], 0);
  return sum('usual_wh') > NORMALLY_OFF * sum('used_wh');
};

/**
 * Everything a reader needs from one meter file: extra use by month, coins, and what chance alone would show.
 * `others` is a second file with homes that got no offer. Without it, use that has a usual level earns no coins.
 */
export function measureFile(text, { from = null, others = null } = {}) {
  const { each, ...file } = readMeterCsv(text);
  const claim = claimPeriod(file.rows, from);
  const all = [...claim.history, ...claim.hours];
  const record = new Map(all.map((row) => [row.period, row]));
  const own = measureExtra(claim.hours, record, claim.record_start_day);
  const needed = needsComparison(own.months);
  const summed = (extra) => { const sum = (key) => extra.months.reduce((total, month) => total + month[key], 0); return { hours: sum('hours'), used_wh: sum('used_wh'), usual_wh: sum('usual_wh'), net_wh: sum('net_wh') }; };
  const share = (run) => (run.usual_wh > 0 ? run.net_wh / run.usual_wh : null);
  const blanks = blankRuns(all, claim.history.length);
  const chance = blanks.map(share).filter((x) => x !== null);
  const paid = blanks.filter((run) => run.used_wh > 0).map((run) => run.paid_wh / run.used_wh).sort((a, b) => a - b);
  const base = { ...file, claim, needs_comparison: needed, own_coins: coinsFor(own.matchedWh) };
  if (others !== null && own.months.length && needed) {
    const group = readMeterCsv(others, { comparison: true });
    const twice = group.homes.find((name) => file.homes.includes(name));
    if (twice) fail(`"${twice}" is in both files. A home that got the offer cannot be in the comparison group.`);
    const place = new Map(group.rows.map((row, i) => [row.period, i]));
    const gap = all.find((row) => !place.has(row.period));
    if (gap) fail(`The comparison file has no reading for ${gap.period.replace('T', ' ')}:00 UTC. It must cover the same hours.`);
    const extra = measureAgainstGroup(claim.hours, record, claim.record_start_day, new Map(group.rows.map((row) => [row.period, row.used_wh])));
    if (extra.problem) fail(extra.problem);
    const total = summed(extra);
    const enough = file.homes.length >= MIN_HOMES.offered && group.homes.length >= MIN_HOMES.comparison;
    const skip = file.rows.findIndex((row) => row.period === all[0].period);
    const redraw = enough ? redrawHomes(all, claim.history.length, claim.record_start_day, each.map((use) => use.slice(skip, skip + all.length)),
      group.each.map((use) => all.map((row) => use[place.get(row.period)]))) : null;
    const verdict = !total.hours ? 'no_spare_hours' : total.net_wh <= 0 ? 'none' : !enough ? 'too_few_homes' : redraw.above >= 0.975 * redraw.draws ? 'clear' : 'within_chance';
    const sum = (key) => extra.months.reduce((all_, month) => all_ + month[key], 0);
    return { ...base, extra, total, coins: coinsFor(extra.matchedWh), extra_share: share(total), blank_shares: chance, paid_by_chance: null, verdict,
      comparison: { homes: group.homes, left_out: group.left_out, before_days: extra.before_days, own_net_wh: sum('own_net_wh'), group_net_wh: sum('group_net_wh'), redraw,
        record: all.map((row) => ({ period: row.period, used_wh: group.rows[place.get(row.period)].used_wh })) } };
  }
  const total = summed(own);
  const extraShare = share(total);
  // A machine that is normally off has no usual use to compare with, so chance cannot be worked out this way.
  const verdict = !total.hours ? 'no_spare_hours' : total.net_wh <= 0 ? 'none' : total.usual_wh === 0 ? 'normally_off'
    : chance.length < 10 ? 'not_enough_days' : extraShare > Math.max(...chance) ? 'clear' : 'within_chance';
  return { ...base, extra: own, total, coins: needed ? 0 : coinsFor(own.matchedWh), extra_share: extraShare, blank_shares: chance,
    paid_by_chance: paid.length ? paid[Math.floor(paid.length / 2)] : null, verdict, comparison: null };
}

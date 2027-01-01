const isObj = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new TypeError(message); };
const isNonNegInt = value => Number.isInteger(value) && value >= 0;
const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);
function validateAttempt(attempt, side) {
  if (!isObj(attempt)) fail(`${side} attempt must be an object`);
  for (const field of ['ok', 'wrong_release', 'timeout']) {
    if (typeof attempt[field] !== 'boolean') fail(`${side}.${field} must be a boolean`);
  }
  for (const field of ['ms', 'events', 'calls']) {
    if (!isNonNegInt(attempt[field])) fail(`${side}.${field} must be a nonnegative integer`);
  }
  if (attempt.error !== undefined && typeof attempt.error !== 'string') fail(`${side}.error must be a string`);
}
function validateRow(row) {
  if (!isObj(row)) fail('row must be an object');
  if (row.mode !== 'shared' && row.mode !== 'independent') fail('invalid mode');
  if (typeof row.moving !== 'boolean') fail('moving must be a boolean');
  if (!Number.isInteger(row.seed) || row.seed <= 0) fail('seed must be a positive integer');
  if (!Number.isInteger(row.ticks) || row.ticks <= 0) fail('ticks must be a positive integer');
  if (row.color !== 'red' && row.color !== 'blue') fail('invalid color');
  if (row.gui === undefined || row.native === undefined) fail('missing pair side');
  validateAttempt(row.gui, 'gui');
  validateAttempt(row.native, 'native');
  if (row.replay !== undefined) {
    if (!['raw', 'centered'].includes(row.replay)) fail('invalid replay');
    if (row.gui.calls || row.native.calls) fail('replays must use zero model calls');
  } else if (row.mode === 'shared' && (row.gui.calls !== 1 || row.native.calls !== 1)) {
    fail('shared calls must be 1');
  }
}
function statsOf(attempts) {
  const successes = attempts.filter(attempt => attempt.ok);
  const ms = successes.map(attempt => attempt.ms).sort((a, b) => a - b);
  const mid = ms.length >> 1;
  return {
    successes: successes.length,
    wrong_releases: sum(attempts, attempt => attempt.wrong_release ? 1 : 0),
    timeouts: sum(attempts, attempt => attempt.timeout ? 1 : 0),
    median_ms: ms.length === 0 ? null : ms.length % 2 ? ms[mid] : (ms[mid - 1] + ms[mid]) / 2,
    events: sum(attempts, attempt => attempt.events),
    calls: sum(attempts, attempt => attempt.calls),
  };
}
export function summarize(rows) {
  if (!Array.isArray(rows)) fail('rows must be an array');
  const seen = new Set();
  const groups = new Map();
  for (const row of rows) {
    validateRow(row);
    if (row.replay !== rows[0].replay) fail('report each replay cohort separately');
    if (row.policy !== rows[0].policy) fail('report each policy separately');
    const pairKey = JSON.stringify([row.mode, row.moving, row.seed, row.ticks, row.color]);
    if (seen.has(pairKey)) fail('duplicate pair key');
    seen.add(pairKey);
    const groupKey = JSON.stringify([row.mode, row.moving]);
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        mode: row.mode, moving: row.moving, pairs: 0, both: 0, neither: 0,
        guiOnly: 0, nativeOnly: 0, gui: [], native: [],
      });
    }
    const group = groups.get(groupKey);
    group.pairs += 1;
    if (row.gui.ok) group[row.native.ok ? 'both' : 'guiOnly'] += 1;
    else group[row.native.ok ? 'nativeOnly' : 'neither'] += 1;
    group.gui.push(row.gui);
    group.native.push(row.native);
  }
  return [...groups.values()].map(group => ({
    mode: group.mode, moving: group.moving, pairs: group.pairs, both: group.both,
    neither: group.neither, guiOnly: group.guiOnly, nativeOnly: group.nativeOnly,
    gui: statsOf(group.gui), native: statsOf(group.native),
  }));
}

// Read the checked-in records or a fresh JSONL stream. Shared predictions
// appear on both sides of a pair but cost only one session.
if (import.meta.main) {
  const {readFileSync} = await import('node:fs');
  const input = readFileSync(process.argv[2] ?? 0, 'utf8').trim();
  const rows = input.startsWith('[') ? JSON.parse(input) : input.split(/\r?\n/).map(line => JSON.parse(line));
  for (const group of summarize(rows)) {
    const sessions = group.gui.calls + (group.mode === 'shared' ? 0 : group.native.calls);
    console.log(JSON.stringify({cohort:rows[0].replay ?? rows[0].policy ?? 'first', sessions, ...group}));
  }
}

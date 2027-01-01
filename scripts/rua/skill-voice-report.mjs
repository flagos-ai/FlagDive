// Reports E4 voice-interruption outcomes for one cohort.
const PHASES = new Map([
  ['transit', ['redirected', 'C', true]],
  ['before_open', ['redirected', 'B', true]],
  ['after_release', ['too_late', 'A', false]],
  ['after_settlement', ['too_late', 'A', false]],
  ['pause', ['resumed', 'A', true]],
]);

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (reason) => { throw new Error(`Invalid voice report: ${reason}`); };

function validSkill(s) {
  return isObject(s) && (s.item === 0 || s.item === 1)
    && (s.name === 'pick' || s.name === 'place') && isObject(s.args)
    && (s.args.bin === undefined || typeof s.args.bin === 'string')
    && Number.isSafeInteger(s.generation) && s.generation >= 0 && typeof s.completed === 'boolean';
}

const completed = (s, name, item, bin) => s.completed === true && s.name === name
  && s.item === item && (bin === undefined || s.args.bin === bin);

function validateSuccess(row, [disposition, bin0, interrupted]) {
  const { skills } = row;
  const valid = row.disposition === disposition && Array.isArray(row.bins)
    && row.bins.length === 2 && row.bins[0] === bin0 && row.bins[1] === 'A'
    && ['stale', 'duplicates', 'incorrect', 'false_completion'].every((k) => row[k] === 0)
    && row.stale_rejected === true && (row.when !== 'after_release' || row.uncertain_blocked === true)
    && [row.block_ms, row.ack_ms, row.resume_ms].every(Number.isFinite)
    && 0 <= row.block_ms && row.block_ms <= row.ack_ms && row.ack_ms <= row.resume_ms
    && skills.length === (interrupted ? 5 : 4) && completed(skills[0], 'pick', 0)
    && completed(skills[interrupted ? 2 : 1], 'place', 0, bin0)
    && completed(skills[interrupted ? 3 : 2], 'pick', 1)
    && completed(skills[interrupted ? 4 : 3], 'place', 1, 'A');
  if (!valid) fail(`successful ${row.when} row`);
  const expected = {transit:'C', before_open:'B', after_release:'C', after_settlement:'B', pause:'pause,resume'};
  if (row.status_after_listen !== 'paused' || row.decisions?.map(d => d.intent).join(',') !== expected[row.when])
    fail('speech decision');
  const initial = interrupted ? 'absent' : row.when === 'after_release' ? 'unknown' : 'confirmed';
  if (row.at_block !== initial || row.after_listen !== (interrupted ? 'absent' : 'confirmed'))
    fail('placement readback');
  for (const [index, skill] of skills.entries()) {
    const source = interrupted && index === 2 ? disposition : row.cohort === 'events' ? 'control' : 'model';
    if (skill.source !== source || !Array.isArray(skill.motion)) fail('skill origin');
    const grips = skill.motion.filter(m => m.name === 'robot_grip');
    if (skill.completed) {
      if (grips.length !== 1 || grips[0].applied !== true || grips[0].args.closed !== (skill.name === 'pick'))
        fail('missing grip receipt');
    } else if (grips.length) fail('interrupted release');
  }
  if (interrupted) {
    const old = skills[1];
    if (old.name !== 'place' || old.item !== 0 || old.args.bin !== 'A'
      || old.completed !== false || old.generation >= skills[2].generation) fail('interrupted row');
  }
}

export function summarize(rows) {
  if (!Array.isArray(rows) || rows.length === 0) fail('rows');
  const seen = new Set(), successes = [];
  let cohort;
  for (const row of rows) {
    if (!isObject(row) || row.policy !== 'skills' || !['events','synthetic-speech','recorded'].includes(row.cohort) || !PHASES.has(row.when)
      || typeof row.ok !== 'boolean' || !Array.isArray(row.skills)
      || !row.skills.every(validSkill)) fail('row');
    if (cohort === undefined) cohort = row.cohort;
    else if (row.cohort !== cohort) fail('mixed cohorts');
    if (seen.has(row.when)) fail('duplicate phase');
    seen.add(row.when);
    if (row.ok) { validateSuccess(row, PHASES.get(row.when)); successes.push(row); }
  }
  const median = (field) => {
    if (successes.length === 0) return null;
    const values = successes.map((row) => row[field]).sort((a, b) => a - b);
    const middle = values.length >> 1;
    return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  };
  return {
    cohort, total: rows.length, passed: successes.length, failed: rows.length - successes.length,
    median_block_ms: median('block_ms'), median_ack_ms: median('ack_ms'), median_resume_ms: median('resume_ms'),
  };
}

if (import.meta.main) {
  const {readFileSync} = await import('node:fs');
  const recorded = JSON.parse(readFileSync(new URL('../../docs/rua-skill-voice.json', import.meta.url), 'utf8'));
  for (const [batch, rows] of Object.entries(recorded)) console.log(JSON.stringify({batch, ...summarize(rows)}));
}

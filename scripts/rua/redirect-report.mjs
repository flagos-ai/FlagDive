import {readFileSync} from 'node:fs';
import {scenes,redirects,verifyTrace} from './redirects.mjs';

const SEEDS = new Set(scenes.map(([seed])=>seed));
const COHORTS = new Set(['events', 'synthetic-speech']);
const SCENARIOS = { short: ['C'], polite: ['C'], cb: ['C', 'B'], bc: ['B', 'C'] };

const median = values => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function turnsOk(turns, intents) {
  return Array.isArray(turns) && turns.length === intents.length && turns.every((turn, i) =>
    turn && turn.intent === intents[i] && turn.disposition === 'redirected' && turn.stale_rejected === true &&
    Number.isFinite(turn.block_ms) && Number.isFinite(turn.ack_ms) && Number.isFinite(turn.resume_ms) &&
    turn.block_ms >= 0 && turn.block_ms <= turn.ack_ms && turn.ack_ms <= turn.resume_ms);
}

const skillMatches = (skill, expected) => skill && skill.item === expected.item &&
  skill.name === expected.name && skill.completed === expected.completed &&
  (expected.bin === undefined || skill.args?.bin === expected.bin);

function skillsOk(skills, intents) {
  if (!Array.isArray(skills)) return false;
  const first = intents[0], last = intents[intents.length - 1];
  const double = intents.length === 2;
  if (skills.length !== (double ? 6 : 5)) return false;
  const expected = [
    { item: 0, name: 'pick', completed: true },
    { item: 0, name: 'place', bin: 'A', completed: false },
    ...(double ? [{ item: 0, name: 'place', bin: first, completed: false }] : []),
    { item: 0, name: 'place', bin: last, completed: true },
    { item: 1, name: 'pick', completed: true },
    { item: 1, name: 'place', bin: 'A', completed: true },
  ];
  if (!skills.every((skill, i) => skillMatches(skill, expected[i]))) return false;
  const generations = skills.filter(s => s.name === 'place' && s.item === 0).map(s => s.generation);
  return generations.every((generation, i) =>
    Number.isSafeInteger(generation) && generation>=0 && (i === 0 || generation > generations[i - 1]));
}

function rowPassed(row, intents) {
  if (row.ok !== true || !turnsOk(row.turns, intents)) return false;
  if (!Array.isArray(row.bins) || row.bins.length !== 2 || row.bins[0] !== intents.at(-1) || row.bins[1] !== 'A') return false;
  if (row.stale !== 0 || row.duplicates !== 0 || row.false_completion !== 0 || row.incorrect !== 0) return false;
  return skillsOk(row.skills, intents);
}

export function summarize(rows) {
  if (!Array.isArray(rows) || !COHORTS.has(rows[0]?.cohort)) throw new Error('invalid rows or cohort');
  const cohort = rows[0].cohort;
  const seen = new Set();
  for (const row of rows) {
    if (!row || !SEEDS.has(row.seed) || !Object.hasOwn(SCENARIOS, row.scenario) ||
      typeof row.ok!=='boolean' || row.cohort !== cohort) throw new Error('invalid trial');
    const key = `${row.seed}:${row.scenario}`;
    if (seen.has(key)) throw new Error('duplicate trial');
    seen.add(key);
  }
  if (seen.size !== SEEDS.size * Object.keys(SCENARIOS).length) throw new Error('incomplete batch');
  const blocks = [], acks = [], resumes = [];
  const audio = new Map();
  let singlePassed = 0, doublePassed = 0, verifiedTurns = 0;
  let recognized = 0, reminders = 0, early = 0;
  for (const row of rows) {
    const intents = SCENARIOS[row.scenario];
    for (const [i,decision] of (row.decisions??[]).entries()) {
      if (decision.intent === intents[i]) recognized++;
      if (cohort === 'events') continue;
      const clip = redirects[row.scenario][i], hash = decision.pcm_sha256;
      if (!clip || !/^[0-9a-f]{64}$/.test(hash) || (audio.has(clip) && audio.get(clip)!==hash))
        throw new Error('inconsistent audio fixture');
      audio.set(clip,hash);
      reminders += decision.reviews;
      early += decision.early;
    }
    if (!row.ok) continue;
    if (!rowPassed(row, intents)) throw new Error('inconsistent trial: '+row.seed+' '+row.scenario);
    verifyTrace(row);
    intents.length === 1 ? singlePassed++ : doublePassed++;
    verifiedTurns += row.turns.length;
    for (const { block_ms, ack_ms, resume_ms } of row.turns) {
      blocks.push(block_ms); acks.push(ack_ms); resumes.push(resume_ms);
    }
  }
  if (new Set(audio.values()).size!==audio.size) throw new Error('duplicate audio fixture');
  return { cohort, total: rows.length, passed: singlePassed + doublePassed, singlePassed, doublePassed,
    requestedTurns: rows.reduce((n,row)=>n+SCENARIOS[row.scenario].length,0),
    recognized, reminders, early, verifiedTurns,
    medianBlockMs: median(blocks), medianAckMs: median(acks), medianResumeMs: median(resumes) };
}

if(import.meta.main){
  const batches=JSON.parse(readFileSync(new URL('../../docs/rua-redirects.json',import.meta.url),'utf8'));
  for(const rows of [batches.events,batches.speech])console.log(JSON.stringify(summarize(rows)));
}

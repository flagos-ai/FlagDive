import {readFileSync} from 'node:fs';
import {scenes,redirects,orderScopes,queueCases,verifyTrace} from './redirects.mjs';

const SEEDS = new Set(scenes.map(([seed])=>seed));
const COHORTS = new Set(['events', 'synthetic-speech']);
const SCENARIOS = { short: ['C'], polite: ['C'], cb: ['C', 'B'], bc: ['B', 'C'] };

const median = values => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function turnsOk(turns, intents, disposition) {
  return Array.isArray(turns) && turns.length === intents.length && turns.every((turn, i) =>
    turn && turn.intent === intents[i] && turn.disposition === disposition && turn.stale_rejected === true &&
    Number.isFinite(turn.block_ms) && Number.isFinite(turn.ack_ms) && Number.isFinite(turn.resume_ms) &&
    turn.block_ms >= 0 && turn.block_ms <= turn.ack_ms && turn.ack_ms <= turn.resume_ms);
}

const skillMatches = (skill, expected) => skill && skill.item === expected.item &&
  skill.name === expected.name && skill.completed === expected.completed &&
  (expected.bin === undefined || skill.args?.bin === expected.bin);

function skillsOk(skills, intents, bins) {
  if (!Array.isArray(skills)) return false;
  const first = intents[0];
  const double = intents.length === 2;
  const expected = [
    { item: 0, name: 'pick', completed: true },
    { item: 0, name: 'place', bin: 'A', completed: false },
    ...(double ? [{ item: 0, name: 'place', bin: first, completed: false }] : []),
    { item: 0, name: 'place', bin: bins[0], completed: true },
    ...bins.slice(1).flatMap((bin,i)=>[
      { item: i+1, name: 'pick', completed: true },
      { item: i+1, name: 'place', bin, completed: true }
    ])
  ];
  if (skills.length !== expected.length) return false;
  if (!skills.every((skill, i) => skillMatches(skill, expected[i]))) return false;
  const generations = skills.filter(s => s.name === 'place' && s.item === 0).map(s => s.generation);
  return generations.every((generation, i) =>
    Number.isSafeInteger(generation) && generation>=0 && (i === 0 || generation > generations[i - 1]));
}

function rowPassed(row, intents, scope) {
  const next = scope?.intent.startsWith('next:');
  const bins = scope?.bins ?? [intents.at(-1),'A'];
  const disposition=scope?.step?'order_redirected':next?'next_redirected':'redirected';
  if (row.ok !== true || !turnsOk(row.turns, intents, disposition)) return false;
  if (scope) {
    const changed = row.turns[0].changed;
    if (row.when!==scope.when || !Array.isArray(changed) || changed.length!==1 || changed[0] !== (scope.step??(next?3:1))) return false;
  }
  if (!Array.isArray(row.bins) || row.bins.length !== bins.length || bins.some((b,i)=>b!==row.bins[i])) return false;
  if (row.stale !== 0 || row.duplicates !== 0 || row.false_completion !== 0 || row.incorrect !== 0) return false;
  return skillsOk(row.skills, intents, bins);
}

export function summarize(rows,{scoped=false,queued=false}={}) {
  if(scoped&&queued)throw Error('Choose one order experiment');
  const fixtures=queued?queueCases:scoped?orderScopes:null;
  const scenarios=fixtures?Object.fromEntries(Object.entries(fixtures).map(([key,s])=>[key,[s.intent]])):SCENARIOS;
  if (!Array.isArray(rows) || !COHORTS.has(rows[0]?.cohort)) throw new Error('invalid rows or cohort');
  const cohort = rows[0].cohort;
  const seen = new Set();
  for (const row of rows) {
    if (!row || !SEEDS.has(row.seed) || !Object.hasOwn(scenarios, row.scenario) ||
      typeof row.ok!=='boolean' || row.cohort !== cohort) throw new Error('invalid trial');
    if(queued&&row.emptyPlaceSessions!==undefined){
      const orders=row.emptyPlaceSessions;
      if(cohort!=='synthetic-speech'||!Array.isArray(orders)||new Set(orders).size!==orders.length||
         orders.some(id=>![1,2,3].includes(id)))throw Error('Invalid place session retry');
    }
    const key = `${row.seed}:${row.scenario}`;
    if (seen.has(key)) throw new Error('duplicate trial');
    seen.add(key);
  }
  if (seen.size !== SEEDS.size * Object.keys(scenarios).length) throw new Error('incomplete batch');
  const blocks = [], acks = [], resumes = [];
  const audio = new Map();
  let singlePassed = 0, doublePassed = 0, verifiedTurns = 0;
  let recognized = 0, reminders = 0, early = 0, formatRepairs=0;
  for (const row of rows) {
    const intents = scenarios[row.scenario];
    for (const [i,decision] of (row.decisions??[]).entries()) {
      if (decision.intent === intents[i]) recognized++;
      if (cohort === 'events') continue;
      const clip = fixtures ? [row.scenario][i] : redirects[row.scenario][i], hash = decision.pcm_sha256;
      if (!clip || !/^[0-9a-f]{64}$/.test(hash) || (audio.has(clip) && audio.get(clip)!==hash))
        throw new Error('inconsistent audio fixture');
      audio.set(clip,hash);
      if(![0,1].includes(decision.formatRepairs??0))throw Error('Invalid format repair count');
      formatRepairs+=decision.formatRepairs??0;
      reminders += decision.reviews;
      early += decision.early;
    }
    if (!row.ok) continue;
    if (!rowPassed(row, intents, fixtures?.[row.scenario])) throw new Error('inconsistent trial: '+row.seed+' '+row.scenario);
    verifyTrace(row);
    if (intents.length === 1) singlePassed++;
    else doublePassed++;
    verifiedTurns += row.turns.length;
    for (const { block_ms, ack_ms, resume_ms } of row.turns) {
      blocks.push(block_ms); acks.push(ack_ms); resumes.push(resume_ms);
    }
  }
  if (new Set(audio.values()).size!==audio.size) throw new Error('duplicate audio fixture');
  return { cohort, total: rows.length, passed: singlePassed + doublePassed, singlePassed, doublePassed,
    ...(scoped?{
      currentPassed:rows.filter(r=>r.ok&&orderScopes[r.scenario].intent.startsWith('current:')).length,
      nextPassed:rows.filter(r=>r.ok&&orderScopes[r.scenario].intent.startsWith('next:')).length
    }:{}),
    ...(fixtures?{
      interrupted:rows.filter(r=>r.turns?.[0]?.stale_rejected===true).length,
      formatRepairs
    }:{}),
    ...(queued?{
      emptyPlaceSessions:rows.reduce((sum,r)=>sum+(r.emptyPlaceSessions?.length??0),0),
      byOrder:Object.fromEntries(Object.keys(queueCases).map(key=>
        [key,rows.filter(r=>r.scenario===key&&r.ok).length]))
    }:{}),
    requestedTurns: rows.reduce((n,row)=>n+scenarios[row.scenario].length,0),
    recognized, reminders, early, verifiedTurns,
    medianBlockMs: median(blocks), medianAckMs: median(acks), medianResumeMs: median(resumes) };
}

// Follow-ups have a different listening budget. Check them against the
// original speech cohort without replacing a row or changing its score.
export function queueFollowups(speech,followups){
  const pending=new Map(speech.filter(r=>!r.ok&&r.error?.startsWith('No spoken instruction after 1 early'))
    .map(r=>[r.seed+':'+r.scenario,r]));
  let passed=0,recognized=0;
  for(const row of followups){
    const key=row.seed+':'+row.scenario;
    if(!pending.delete(key)||row.cohort!=='synthetic-speech'||typeof row.ok!=='boolean')
      throw Error('Unexpected follow-up');
    const fixture=queueCases[row.scenario];
    const reference=speech.find(r=>r.scenario===row.scenario&&r.ok);
    if(row.decisions?.length){
      const [decision]=row.decisions;
      if(row.decisions.length!==1||!reference||decision.pcm_sha256!==reference.decisions[0].pcm_sha256)
        throw Error('Inconsistent follow-up audio');
      if(decision.intent===fixture.intent)recognized++;
    }
    if(!row.ok)continue;
    if(!rowPassed(row,[fixture.intent],fixture))throw Error('Inconsistent follow-up');
    verifyTrace(row);
    passed++;
  }
  if(pending.size)throw Error('Missing follow-up');
  return {total:followups.length,recognized,passed};
}

if(import.meta.main){
  const scoped=process.argv.includes('--order-scope');
  const queued=process.argv.includes('--order-queue');
  const file=queued?'rua-order-queue.json':scoped?'rua-order-scope.json':'rua-redirects.json';
  const batches=JSON.parse(readFileSync(new URL('../../docs/'+file,import.meta.url),'utf8'));
  for(const [run,rows] of Object.entries(batches)){
    const result=queued&&run==='followups'?queueFollowups(batches.speech,rows):summarize(rows,{scoped,queued});
    console.log(JSON.stringify(scoped||queued?{run,...result}:result));
  }
}

import { readFile } from 'node:fs/promises';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validArm = arm => isObject(arm) && typeof arm.ok === 'boolean'
  && Number.isInteger(arm.calls) && arm.calls >= 0
  && typeof arm.lift === 'boolean' && Array.isArray(arm.steps) && arm.steps.length === arm.calls
  && (!arm.ok || (arm.lift && arm.retained && arm.releases === 1 && arm.settled === 'A'));
const validRow = (row, skill) => isObject(row) && Number.isInteger(row.seed) && Number.isInteger(row.ticks)
  && ['red', 'blue'].includes(row.color) && typeof row.moving === 'boolean'
  && typeof row.image === 'string' && row.image.length > 0
  && (skill ? validArm(row.skill) : validArm(row.gui) && validArm(row.native));
const rowKey = row => JSON.stringify([row.seed, row.ticks, row.color, row.moving]);
const emptyStats = () => ({ successes: 0, lifts: 0, calls: 0 });
const emptyBelt = belt => ({ belt, pairs: 0, gui: emptyStats(), native: emptyStats(), skill: emptyStats() });
const addArm = (stats, arm) => {
  stats.successes += Number(arm.ok);
  stats.lifts += Number(arm.lift);
  stats.calls += arm.calls;
};

export function summarize(base, skills) {
  if (!Array.isArray(base) || !Array.isArray(skills) || !base.length || !skills.length) {
    throw new Error('base and skills must be non-empty arrays');
  }
  const index = (rows, isSkill) => {
    const map = new Map();
    for (const row of rows) {
      if (!validRow(row, isSkill)) throw new Error('malformed row');
      if (row.policy !== rows[0].policy || !(isSkill ? ['skill', 'skill-centered'] : ['autonomous']).includes(row.policy))
        throw new Error('unexpected or mixed policy');
      for (const arm of isSkill ? [row.skill] : [row.gui, row.native]) {
        if (arm.steps[0]?.image !== row.image || (arm.ok && arm.picked !== row.color))
          throw new Error('inconsistent evidence');
      }
      const key = rowKey(row);
      if (map.has(key)) throw new Error('duplicate row');
      map.set(key, row);
    }
    return map;
  };
  const baseByKey = index(base, false);
  const skillsByKey = index(skills, true);
  if (baseByKey.size !== skillsByKey.size) throw new Error('unmatched rows');
  const out = [emptyBelt('stopped'), emptyBelt('moving'), emptyBelt('total')];
  for (const [key, baseRow] of baseByKey) {
    const skillRow = skillsByKey.get(key);
    if (skillRow?.image !== baseRow.image) throw new Error('mismatched rows');
    const groups = [out[baseRow.moving ? 1 : 0], out[2]];
    for (const group of groups) {
      group.pairs += 1;
      addArm(group.gui, baseRow.gui);
      addArm(group.native, baseRow.native);
      addArm(group.skill, skillRow.skill);
    }
  }
  return out;
}

async function load(name) {
  return JSON.parse(await readFile(new URL(`../../docs/${name}`, import.meta.url), 'utf8'));
}

if (import.meta.main) {
  const base = await load('rua-autonomous.json');
  for (const name of ['rua-skills.json', 'rua-skills-centered.json']) {
    const skills = await load(name);
    console.log(JSON.stringify({policy: skills[0].policy, results: summarize(base, skills)}));
  }
}

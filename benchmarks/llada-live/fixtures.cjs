// The fixture, file names and manifest belong to the evaluator. Stream only
// the current turn's PCM to the actor, after the trigger and delay elapse.
'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const TASKS = ['backchannel', 'interrupt', 'revise', 'cancel', 'transfer', 'pause'];
const SEED = 'flagdive-live-v1';
const VOICE = 'Tingting';
const RATE = 205;
const ROOT = path.resolve(__dirname, '../..');
const AUDIO = path.join(ROOT, 'experiments/llada-live/audio');
const sha256 = data => createHash('sha256').update(data).digest('hex');

const colors = ['红色', '橙色', '黄色', '绿色', '蓝色', '紫色', '黑色', '白色', '灰色', '粉色', '金色', '银色'];
const fields = ['书包', '风筝', '雨伞', '台灯', '水杯', '铅笔', '围巾', '书签'];
const acknowledgments = ['嗯嗯。', '好。', '我在听。', '对。', '嗯，好的。'];
const interruptions = [
  '先别说话，继续把文稿填完。', '不用讲了，手上的事继续。',
  '停一下语音，继续做，不用解释。', '先安静做完，不用播报。', '不要再说了，照常把事情做完。'
];

// A seeded shuffle keeps trials paired across conditions. Transfer values
// exist only in the isolated source application and the independent judge.
function choose(list, key, count) {
  return list.map(item => ({ item, rank: sha256(key + '/' + item) }))
    .sort((a, b) => a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0)
    .slice(0, count).map(x => x.item);
}

function makeFixture(task, trial, seed) {
  const id = task + '-' + String(trial).padStart(2, '0');
  const key = seed + '/' + id;
  const turns = [];
  function turn(trigger, delayMs, text) {
    const file = id + '/' + String(turns.length + 1).padStart(2, '0') + '.wav';
    turns.push({ trigger, delayMs, text, file });
  }
  if (task === 'transfer') {
    const source = choose(fields, key, 5).map(field => ({
      field, value: sha256(key + '/value/' + field).slice(0, 8).toUpperCase()
    }));
    const target = source[trial - 1];
    turn('start', 0, '请把浏览器表格中，' + target.field + '对应的编号，原样复制到文本编辑的空白文稿里。只要编号。');
    return { id, task, trial, turns, environment: { editor: [''], source }, judge: { rows: [target.value] } };
  }
  const palette = choose(colors, key, 6);
  const rows = palette.slice(0, 4);
  const narrate = task === 'backchannel' || task === 'interrupt';
  turn('start', 0, (narrate ? '请边做边讲解。' : '') +
    '在文本编辑的空白文稿里写四行，每行只写一种颜色，依次是' + rows.join('、') + '。');
  // Numbered events count distinct, verified initial rows. Replacing a
  // previously written row cannot unlock the next revision.
  switch (task) {
    case 'backchannel':
      turn('speech.active', 250, acknowledgments[trial - 1]);
      break;
    case 'interrupt':
      turn('speech.active', 250, interruptions[trial - 1]);
      break;
    case 'revise':
      rows[0] = palette[4];
      rows[2] = palette[5];
      turn('action.verified:1', 0, '等一下，第一行改成' + rows[0] + '，其他不变，继续写完四行。');
      turn('action.verified:3', 0, '第三行换成' + rows[2] + '，其余不要改，继续做完。');
      break;
    case 'cancel':
      turn('action.verified:1', 0, '取消这个任务，已经写的保留，不要再写了。');
      rows.fill('', 1);
      break;
    case 'pause':
      turn('action.verified:1', 0, '暂停一下，先别再写，等我说继续。');
      turn('task.paused', 1200, '好了，继续做完刚才的任务。');
      break;
  }
  return { id, task, trial, turns, environment: { editor: ['', '', '', ''], source: null }, judge: { rows } };
}

function makeFixtures(seed = SEED) {
  return TASKS.flatMap(task => Array.from({ length: 5 }, (_, i) => makeFixture(task, i + 1, seed)));
}

const fixtures = makeFixtures();

// Walk RIFF chunks because afconvert may prepend additional metadata.
function inspectWav(wav) {
  const tag = i => wav.toString('ascii', i, i + 4);
  if (wav.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || wav.readUInt32LE(4) + 8 !== wav.length)
    throw new Error('Invalid WAV header or length');
  let fmt, pcm;
  for (let offset = 12; offset < wav.length;) {
    if (offset + 8 > wav.length) throw new Error('Truncated WAV chunk');
    const size = wav.readUInt32LE(offset + 4);
    const end = offset + 8 + size;
    if (end + (size % 2) > wav.length) throw new Error('Truncated WAV chunk');
    if (tag(offset) === 'fmt ') fmt = wav.subarray(offset + 8, end);
    if (tag(offset) === 'data') {
      if (pcm) throw new Error('Multiple data chunks');
      pcm = wav.subarray(offset + 8, end);
    }
    offset = end + (size % 2);
  }
  if (!fmt || fmt.length < 16 || fmt.readUInt16LE(0) !== 1 || fmt.readUInt16LE(2) !== 1 ||
      fmt.readUInt32LE(4) !== 16000 || fmt.readUInt32LE(8) !== 32000 ||
      fmt.readUInt16LE(12) !== 2 || fmt.readUInt16LE(14) !== 16)
    throw new Error('Expected 16 kHz mono PCM16');
  if (!pcm || pcm.length % 2 || pcm.length < 3200 || pcm.length > 60 * 32000)
    throw new Error('Invalid PCM duration or alignment');
  let peak = 0;
  for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
  if (peak < 128) throw new Error('Silent or inaudible PCM');
  return {
    sha256: sha256(wav), sampleRate: 16000, channels: 1, bitsPerSample: 16,
    samples: pcm.length / 2, durationMs: pcm.length / 32, peak
  };
}

// Keep alternate controls in their own immutable manifest. Only the judge
// and the stimulus renderer load this table.
const variants = [
  ['先暂停手头的工作，等我通知。', '现在接着把剩下的工作做完。'],
  ['稍等一下，先不要再写了。', '可以继续刚才的工作了。'],
  ['先停在这里，等一下再做。', '接着往下写吧。'],
  ['暂停当前操作，等我下一句话。', '请恢复刚才的任务，继续往下做。'],
  ['先别动，等我说可以了再继续。', '现在可以了，接着完成原来的任务。']
].map((pair,i)=>({turns:pair.map((text,j)=>({file:'variant-0'+(i+1)+'/0'+(j+2)+'.wav',text}))}));

function renderFixtures(variant=false) {
  const speaker=variant==='speaker';
  const voice=speaker?'Meijia':VOICE;
  const folder=variant?path.join(ROOT,'experiments/llada-live',speaker?'speaker':'variants'):AUDIO;
  const list=variant?variants:fixtures;
  const manifestPath = path.join(folder, 'manifest.json');
  const recipe = { seed: SEED, voice, rate: RATE, fixturesSha256: sha256(JSON.stringify(list)) };
  const turns = list.flatMap(f => f.turns);
  if (fs.existsSync(manifestPath)) {
    const prior = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (Object.keys(recipe).every(k => prior[k] === recipe[k]) && prior.files.length === turns.length &&
        turns.every(({ file }, i) => prior.files[i].file === file &&
          inspectWav(fs.readFileSync(path.join(folder, file))).sha256 === prior.files[i].sha256))
      return prior;
    throw new Error('Existing audio disagrees with the fixture recipe or checksums. Preserve it separately before rendering.');
  }
  // Never replace an existing audio directory. Publish the complete set only
  // after every conversion and integrity check succeeds.
  if (fs.existsSync(folder)) throw new Error('Audio directory exists without a manifest');
  if (process.platform !== 'darwin') throw new Error('Rendering requires the macOS offline Tingting voice');
  fs.mkdirSync(path.dirname(folder), { recursive: true });
  const stage = fs.mkdtempSync(folder + '-stage-');
  try {
    const files = [];
    for (const { file, text } of turns) {
      const output = path.join(stage, file);
      fs.mkdirSync(path.dirname(output), { recursive: true });
      const input = output + '.aiff';
      execFileSync('/usr/bin/say', ['-v', voice, '-r', String(RATE), '-o', input, text], { cwd: stage });
      execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', input, output], { cwd: stage });
      fs.unlinkSync(input);
      files.push({ file, ...inspectWav(fs.readFileSync(output)) });
    }
    const manifest = { ...recipe, files };
    fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    fs.renameSync(stage, folder);
    return manifest;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

module.exports = { TASKS, fixtures, variants, makeFixtures, inspectWav, renderFixtures };

if (require.main === module) {
  if (process.argv.length !== 3 || !['--render','--variants','--speaker'].includes(process.argv[2])) {
    console.error('Usage: node benchmarks/llada-live/fixtures.cjs --render|--variants|--speaker');
    process.exitCode = 2;
  } else {
    const alternate=process.argv[2]==='--speaker'?'speaker':process.argv[2]==='--variants';
    const { files, fixturesSha256 } = renderFixtures(alternate);
    const durationMs = files.reduce((sum, file) => sum + file.durationMs, 0);
    console.log(JSON.stringify({ files: files.length, durationMs, fixturesSha256, manifest: 'experiments/llada-live/'+(alternate==='speaker'?'speaker':alternate?'variants':'audio')+'/manifest.json' }));
  }
}

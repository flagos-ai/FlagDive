'use strict';

const {before, test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const INITIAL = 'ORDER | RED | BLUE | ACTUAL RED | ACTUAL BLUE\nR17 | B | A | - | -\nR28 | C | B | C | B\nR42 | A | B | - | -\n';
let template, fulfill;
before(async () => {
  ({template, fulfill} = await import('../scripts/rua/ledger.mjs'));
});

function expected(order) {
  return template
    .replace(`${order.id} | ${order.red} | ${order.blue} | - | -`,
      `${order.id} | ${order.red} | ${order.blue} | C | ${order.blue}`);
}

async function fixtureFor(t) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'flagdive-ledger-'));
  t.after(() => fsp.rm(root, {recursive: true, force: true}));
  const source = path.join(root, 'orders.txt');
  const draft = path.join(root, 'orders.draft');
  await fsp.writeFile(source, template, 'utf8');
  return {root, source, draft};
}

function desktopFor(fx, hook = {}) {
  let reads = 0, stages = 0;
  return {
    get reads() { return reads; },
    get stages() { return stages; },
    read() {
      reads++;
      return fs.readFileSync(fx.source, 'utf8');
    },
    stage(text) {
      stages++;
      assert.equal(fs.readFileSync(fx.draft, 'utf8'), '', 'draft must exist and be empty');
      fs.writeFileSync(fx.draft, text, 'utf8');
      hook.stage?.(text);
      return fs.readFileSync(fx.draft, 'utf8');
    }
  };
}

function selectFor(calls) {
  return ({text, id}) => {
    calls.push({text, id});
    const line = text.split('\n').find(row => row.startsWith(`${id} | `));
    if (!line) throw new Error(`Order ${id} not found`);
    const [orderId, red, blue] = line.split(' | ');
    return {id: orderId, red, blue};
  };
}

function evidence(order, patch = {}) {
  return {
    colors: ['red', 'blue'],
    lifts: [0, 1],
    releases: [0, 1],
    bins: ['C', order.blue],
    held: null,
    intent: 'C',
    settled: ['C', order.blue],
    ...patch
  };
}

function sortFor(calls, make = order => evidence(order)) {
  return order => {
    calls.push({...order});
    return make(order);
  };
}

test('template is exact UTF-8 document text', () => {
  assert.equal(template, INITIAL);
});

test('updates only selected actual bins for both valid rows', async t => {
  for (const order of [
    {id: 'R17', red: 'B', blue: 'A'},
    {id: 'R42', red: 'A', blue: 'B'}
  ]) {
    await t.test(order.id, async t => {
      const fx = await fixtureFor(t);
      const selectCalls = [], sortCalls = [];
      const desktop = desktopFor(fx);
      const result = await fulfill({
        fixture: fx,
        id: order.id,
        desktop,
        select: selectFor(selectCalls),
        sort: sortFor(sortCalls)
      });
      const want = expected(order);
      assert.equal(result, want);
      assert.equal(await fsp.readFile(fx.source, 'utf8'), want);
      assert.deepEqual(selectCalls, [{text: template, id: order.id}]);
      assert.deepEqual(sortCalls, [order]);
      assert.equal(desktop.stages, 1);
      assert.equal(fs.existsSync(fx.draft), false);
    });
  }
});

test('rejects a wrong selected order before sorting', async t => {
  const fx = await fixtureFor(t);
  const sortCalls = [];
  const desktop = desktopFor(fx);
  await assert.rejects(fulfill({
    fixture: fx,
    id: 'R17',
    desktop,
    select: () => ({id: 'R42', red: 'A', blue: 'B'}),
    sort: sortFor(sortCalls)
  }));
  assert.equal(sortCalls.length, 0);
  assert.equal(desktop.stages, 0);
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
});

test('rejects an already completed target', async t => {
  const fx = await fixtureFor(t);
  const sortCalls = [];
  const desktop = desktopFor(fx);
  await assert.rejects(fulfill({
    fixture: fx,
    id: 'R28',
    desktop,
    select: selectFor([]),
    sort: sortFor(sortCalls)
  }));
  assert.equal(sortCalls.length, 0);
  assert.equal(desktop.stages, 0);
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
});

test('rejects invalid evidence without staging', async t => {
  const bad = [
    ['missing settlement', () => ({settled: ['C', null]})],
    ['short settlement', () => ({settled: ['C']})],
    ['duplicate release', () => ({releases: [0, 1, 1]})],
    ['blue follows another order', order => {
      const wrong = order.blue === 'A' ? 'B' : 'A';
      return {bins: ['C', wrong], settled: ['C', wrong]};
    }]
  ];
  for (const [name, patch] of bad) {
    await t.test(name, async t => {
      const fx = await fixtureFor(t);
      const sortCalls = [];
      const desktop = desktopFor(fx);
      await assert.rejects(fulfill({
        fixture: fx,
        id: 'R17',
        desktop,
        select: selectFor([]),
        sort: sortFor(sortCalls, order => evidence(order, patch(order)))
      }));
      assert.equal(sortCalls.length, 1);
      assert.equal(desktop.stages, 0);
      assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
    });
  }
});

test('rejects and preserves an unexpected source change', async t => {
  for (const when of ['during sort', 'during staging']) {
    await t.test(when, async t => {
      const fx = await fixtureFor(t);
      const external = expected({id: 'R42', red: 'A', blue: 'B'});
      const sortCalls = [];
      let changed = false;
      const desktop = desktopFor(fx, {
        stage() {
          if (when === 'during staging') {
            fs.writeFileSync(fx.source, external, 'utf8');
            changed = true;
          }
        }
      });
      const sort = sortFor(sortCalls, order => {
        if (when === 'during sort') {
          fs.writeFileSync(fx.source, external, 'utf8');
          changed = true;
        }
        return evidence(order);
      });
      await assert.rejects(fulfill({
        fixture: fx,
        id: 'R17',
        desktop,
        select: selectFor([]),
        sort
      }));
      assert.equal(changed, true);
      assert.equal(await fsp.readFile(fx.source, 'utf8'), external);
    });
  }
});

test('serializes or rejects concurrent writers without losing an update', async t => {
  const fx = await fixtureFor(t);
  const orders = [
    {id: 'R17', red: 'B', blue: 'A'},
    {id: 'R42', red: 'A', blue: 'B'}
  ];
  const pending = orders.map(order => fulfill({
    fixture: fx,
    id: order.id,
    desktop: desktopFor(fx),
    select: selectFor([]),
    sort: sortFor([])
  }));
  const settled = await Promise.allSettled(pending);
  const fulfilled = settled.filter(row => row.status === 'fulfilled').map(row => row.value);
  const final = await fsp.readFile(fx.source, 'utf8');
  const r17 = expected(orders[0]);
  const r42 = expected(orders[1]);
  const both = template
    .replace('R17 | B | A | - | -', 'R17 | B | A | C | A')
    .replace('R42 | A | B | - | -', 'R42 | A | B | C | B');
  assert.ok(fulfilled.length >= 1);
  assert.ok([r17, r42, both].includes(final));
  assert.ok(fulfilled.every(value => [r17, r42, both].includes(value)));
  if (fulfilled.length === 2) assert.equal(final, both);
  else assert.equal(final, fulfilled[0]);
});

test('rejects retry after ambiguous placement without sorting again', async t => {
  const fx = await fixtureFor(t);
  const sortCalls = [];
  const desktop = desktopFor(fx);
  const args = {
    fixture: fx,
    id: 'R17',
    desktop,
    select: selectFor([]),
    sort: sortFor(sortCalls, order => evidence(order, {
      releases: [0],
      held: 1,
      settled: ['C', null]
    }))
  };
  await assert.rejects(fulfill(args));
  assert.equal(sortCalls.length, 1);
  assert.equal(desktop.stages, 0);
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
  await assert.rejects(fulfill(args));
  assert.equal(sortCalls.length, 1);
  assert.equal(desktop.stages, 0);
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
});

test('recovers interrupted staging and lost ack without repeating work', async t => {
  const order = {id: 'R17', red: 'B', blue: 'A'};
  const want = expected(order);
  for (const fault of ['interrupted', 'lost_ack']) {
    await t.test(fault, async t => {
      const fx = await fixtureFor(t);
      const selectCalls = [], sortCalls = [];
      const desktop = desktopFor(fx);
      const args = {
        fixture: fx,
        id: order.id,
        desktop,
        select: selectFor(selectCalls),
        sort: sortFor(sortCalls)
      };
      await assert.rejects(fulfill({...args, fault}));
      assert.equal(selectCalls.length, 1);
      assert.equal(sortCalls.length, 1);
      assert.equal(desktop.stages, 1);
      assert.equal(
        await fsp.readFile(fx.source, 'utf8'),
        fault === 'interrupted' ? template : want
      );
      const recovered = await fulfill(args);
      assert.equal(recovered, want);
      assert.equal(await fsp.readFile(fx.source, 'utf8'), want);
      assert.equal(selectCalls.length, 1);
      assert.equal(sortCalls.length, 1);
      assert.equal(desktop.stages, 1);
      assert.equal(fs.existsSync(fx.draft), false);
    });
  }
});

test('refuses a changed draft during recovery without replaying the arm', async t => {
  const fx = await fixtureFor(t);
  const calls = [];
  const desktop = desktopFor(fx);
  const args = {fixture: fx, id: 'R17', desktop, select: selectFor([]), sort: sortFor(calls)};
  await assert.rejects(fulfill({...args, fault: 'interrupted'}), /Interrupted write/);
  await fsp.writeFile(fx.draft, 'partial');
  await assert.rejects(fulfill(args), /Draft mismatch/);
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
  assert.equal(calls.length, 1);
  assert.equal(desktop.stages, 1);
});

test('a stale desktop reopen cannot confirm a successful disk write', async t => {
  const fx = await fixtureFor(t);
  const trace = {}, calls = [];
  const desktop = desktopFor(fx);
  const args = {fixture: fx, id: 'R17', trace, desktop, select: selectFor([]), sort: sortFor(calls)};
  const stale = {read: () => template, stage: desktop.stage};
  await assert.rejects(fulfill({...args, desktop: stale}), /Reopen mismatch/);
  assert.deepEqual(trace, {read: true, placement: true, write: true, reopen: false});
  assert.equal(await fulfill(args), expected(calls[0]));
  assert.equal(trace.reopen, true);
  assert.equal(calls.length, 1);
  assert.equal(desktop.stages, 1);
});

test('one task chains verified desktop, arm and desktop actions without logging sheet contents', async t => {
  const fx = await fixtureFor(t);
  const actions = [];
  await fulfill({fixture: fx, id: 'R17', desktop: desktopFor(fx),
    select: selectFor([]), sort: sortFor([]), note: (_, row) => actions.push(row)});
  const verified = actions.filter(a => a.state === 'verified');
  assert.deepEqual(verified.map(a => a.kind), ['read_order', 'sort_order', 'write_order']);
  assert.equal(new Set(verified.map(a => a.task_id)).size, 1);
  assert.equal(new Set(verified.map(a => a.action_id)).size, 3);
  assert.deepEqual(verified[2].depends_on, verified.slice(0, 2).map(a => a.step_id));
  assert(!JSON.stringify(actions).includes('R17'));
  assert(!JSON.stringify(actions).includes(fx.root));
});

test('changing the order during window selection blocks the arm even with stale AX text', async t => {
  const fx = await fixtureFor(t);
  const sorts = [], desktop = desktopFor(fx);
  const read = desktop.read;
  desktop.read = async () => {
    const old = read();
    if (desktop.reads === 2) await fsp.writeFile(fx.source, old.replace('R17', 'R19'));
    return old;
  };
  await assert.rejects(fulfill({fixture: fx, id: 'R17', desktop,
    select: selectFor([]), sort: sortFor(sorts)}), /Source changed/);
  assert.deepEqual(sorts, []);
  assert.equal(desktop.stages, 0);
});

test('late placement after cancellation cannot authorize a write or another pick', async t => {
  const fx = await fixtureFor(t);
  const sorts = [], desktop = desktopFor(fx), events = [];
  const controller = new AbortController();
  const options = {fixture: fx, id: 'R17', desktop, select: selectFor([]),
    note: (_, row) => events.push(row), sort: sortFor(sorts, order => {
      controller.abort();
      return evidence(order);
    })};
  await assert.rejects(fulfill({...options, signal: controller.signal}), /Superseded/);
  assert.deepEqual(events.slice(-3).map(a => a.state), ['late_acceptance', 'late_reply', 'unknown']);
  await assert.rejects(fulfill(options), /Started without verified result/);
  assert.equal(sorts.length, 1);
  assert.equal(desktop.stages, 0);
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
});

test('cancellation after staging blocks publication and requires a matching arm receipt to recover', async t => {
  const fx = await fixtureFor(t);
  const sorts = [], controller = new AbortController();
  const desktop = desktopFor(fx, {stage: () => controller.abort()});
  const options = {fixture: fx, id: 'R17', desktop, select: selectFor([]), sort: sortFor(sorts)};
  await assert.rejects(fulfill({...options, signal: controller.signal}));
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
  const file = path.join(fx.root, (await fsp.readdir(fx.root)).find(s => s.endsWith('.result.json')));
  const result = JSON.parse(await fsp.readFile(file, 'utf8'));
  assert.ok(result.action_id);
  await fsp.writeFile(file, JSON.stringify({...result, action_id: 'another'}));
  await assert.rejects(fulfill(options), /Placement receipt mismatch/);
  await fsp.writeFile(file, JSON.stringify(result));
  assert.equal(await fulfill(options), expected(sorts[0]));
  assert.equal(sorts.length, 1);
  assert.equal(desktop.stages, 1);
});

test('interruption after verified placement but before draft creation resumes only the desktop step', async t => {
  const fx = await fixtureFor(t);
  const sorts = [], calls = [], controller = new AbortController();
  const desktop = desktopFor(fx);
  const options = {fixture: fx, id: 'R17', desktop, select: selectFor(calls), sort: sortFor(sorts)};
  await assert.rejects(fulfill({...options, signal: controller.signal, note: (_, event) => {
    if (event.kind === 'sort_order' && event.state === 'verified') controller.abort();
  }}), {name: 'AbortError'});
  assert.equal(fs.existsSync(fx.draft), false);
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
  assert.equal(await fulfill(options), expected(sorts[0]));
  assert.deepEqual([calls.length, sorts.length, desktop.stages], [1, 1, 1]);
});

test('a stale window cannot verify a document changed during final reopen', async t => {
  const fx = await fixtureFor(t);
  const desktop = desktopFor(fx), read = desktop.read;
  const sorts = [];
  desktop.read = async () => {
    const text = read();
    if (text !== template) await fsp.writeFile(fx.source, text.replace('R17', 'R19'));
    return text;
  };
  const trace = {};
  await assert.rejects(fulfill({fixture: fx, id: 'R17', desktop, trace,
    select: selectFor([]), sort: sortFor(sorts)}), /Source changed/);
  assert.equal(trace.reopen, false);
  assert.equal(sorts.length, 1);
});

test('a stale first desktop read never reaches the selector', async t => {
  const fx = await fixtureFor(t);
  const selects = [], sorts = [], desktop = desktopFor(fx);
  desktop.read = () => template.replace('R17 | B | A', 'R17 | C | A');
  await assert.rejects(fulfill({fixture: fx, id: 'R17', desktop,
    select: selectFor(selects), sort: sortFor(sorts)}), /Source changed/);
  assert.deepEqual([selects.length, sorts.length, desktop.stages], [0, 0, 0]);
});

test('a failed editor launch leaves a blank draft that recovery can stage exactly once', async t => {
  const fx = await fixtureFor(t);
  const selects = [], sorts = [], desktop = desktopFor(fx);
  const options = {fixture: fx, id: 'R17', desktop, select: selectFor(selects), sort: sortFor(sorts)};
  const broken = {read: desktop.read, stage() { throw Error('Editor unavailable'); }};
  await assert.rejects(fulfill({...options, desktop: broken}), /Editor unavailable/);
  assert.equal((await fsp.stat(fx.draft)).size, 0);
  assert.equal(await fulfill(options), expected(sorts[0]));
  assert.deepEqual([selects.length, sorts.length, desktop.stages], [1, 1, 1]);
});

test('recovery preserves an edit made to the blank draft during the source recheck', async t => {
  const fx = await fixtureFor(t);
  const sorts = [], desktop = desktopFor(fx);
  const options = {fixture: fx, id: 'R17', desktop, select: selectFor([]), sort: sortFor(sorts)};
  const broken = {read: desktop.read, stage() { throw Error('Editor unavailable'); }};
  await assert.rejects(fulfill({...options, desktop: broken}), /Editor unavailable/);
  const read = desktop.read;
  desktop.read = async () => {
    await fsp.writeFile(fx.draft, 'manual edit');
    return read();
  };
  await assert.rejects(fulfill(options), /Draft mismatch/);
  assert.equal(await fsp.readFile(fx.draft, 'utf8'), 'manual edit');
  assert.equal(await fsp.readFile(fx.source, 'utf8'), template);
  assert.deepEqual([sorts.length, desktop.stages], [1, 0]);
});

async function queueFixture(t, scenario = 'order2B') {
  const {queueId, queueTemplate} = await import('../scripts/rua/order-queue.mjs');
  const fixture = await fixtureFor(t);
  await fsp.writeFile(fixture.source, queueTemplate);
  const desktop = desktopFor(fixture), calls = [];
  const selection = {id: queueId, scenario, destinations: ['A', 'A', 'C']};
  const second = scenario === 'order2B';
  const bins = second ? ['A', 'B', 'C'] : ['A', 'A', 'B'];
  const receipt = {
    colors: ['red', 'blue', 'red'], lifts: [0, 1, 2], releases: [0, 1, 2], held: null,
    settled: [...bins], bins, intent: second ? 'order2:B' : 'order3:B',
    changed: [second ? 3 : 5], disposition: 'order_redirected', stale: 0, stale_rejected: true
  };
  const options = {fixture, id: queueId, queueScenario: scenario, desktop,
    select: () => selection, sort(order) { calls.push(order); return receipt; }};
  return {options, calls, selection, receipt, queueTemplate};
}

for (const key of ['order2B', 'order3B']) {
  test(key + ' changes only the requested pending destination and preserves the completed row', async t => {
    const {options, calls, selection} = await queueFixture(t, key);
    const expected = key === 'order2B'
      ? '2 | blue | A | B\n3 | red | C | C'
      : '2 | blue | A | A\n3 | red | C | B';
    const text = await fulfill(options);
    assert.equal(text, 'ORDER | COLOR | REQUESTED | ACTUAL\n1 | red | A | A\n' + expected + '\n4 | blue | B | B\n');
    assert.equal(await fulfill(options), text);
    assert.deepEqual(calls, [selection]);
    assert.equal(options.desktop.stages, 1);
  });
}

test('rejects a mismatched desktop queue before starting any pick', async t => {
  const {options, selection, calls} = await queueFixture(t);
  selection.destinations[1] = 'B';
  await assert.rejects(fulfill(options), /Queue selection mismatch/);
  assert.deepEqual(calls, []);
  assert.equal(options.desktop.stages, 0);
});

test('an uncertain or wrong queue outcome blocks the entire sheet and any retry of the arm', async t => {
  for (const patch of [{intent: 'order3:B'}, {changed: [3, 5]}, {held: 2}, {releases: [0, 1, 1]},
    {settled: ['A', 'A', 'B']}, {stale: 1}, {stale_rejected: false}, {bins: ['A', 'B']}]) {
    const {options, receipt, calls, queueTemplate} = await queueFixture(t);
    Object.assign(receipt, patch);
    await assert.rejects(fulfill(options), /Unverified queue evidence/);
    await assert.rejects(fulfill({...options, queueScenario: 'order3B'}), /Started without verified result/);
    assert.equal(await fsp.readFile(options.fixture.source, 'utf8'), queueTemplate);
    assert.equal(calls.length, 1);
    assert.equal(options.desktop.stages, 0);
  }
});

test('a queued draft cannot be published under a different redirect on recovery', async t => {
  const {options, calls, queueTemplate} = await queueFixture(t);
  await assert.rejects(fulfill({...options, fault: 'interrupted'}), /Interrupted write/);
  await assert.rejects(fulfill({...options, queueScenario: 'order3B'}), /Queue selection mismatch/);
  assert.equal(await fsp.readFile(options.fixture.source, 'utf8'), queueTemplate);
  assert.match(await fulfill(options), /2 \| blue \| A \| B/);
  assert.equal(calls.length, 1);
  assert.equal(options.desktop.stages, 1);
});

test('queue recovery cannot treat two missing action IDs as matching evidence', async t => {
  const {options, calls, queueTemplate} = await queueFixture(t);
  await assert.rejects(fulfill({...options, fault: 'interrupted'}), /Interrupted write/);
  const {root, source} = options.fixture;
  for (const name of (await fsp.readdir(root)).filter(n => n.endsWith('.json'))) {
    const file = path.join(root, name);
    const entry = JSON.parse(await fsp.readFile(file, 'utf8'));
    delete entry.action_id;
    await fsp.writeFile(file, JSON.stringify(entry));
  }
  await assert.rejects(fulfill(options), /Placement receipt mismatch/);
  assert.equal(await fsp.readFile(source, 'utf8'), queueTemplate);
  assert.equal(calls.length, 1);
});

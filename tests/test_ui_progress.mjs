// Client edge cases with controlled network scheduling. The native integration
// in test_progress.py covers the same JS against the C service over loopback.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web/progress.js', import.meta.url), 'utf8');
const existing = ['Home', 1, 2, 'house'];
const reply = (data, tag) => Response.json(data, { headers: tag ? { ETag: tag } : {} });

function fixture(initial, { stored = null, tag = '"first"' } = {}) {
  const saved = [], errors = [], updates = [];
  const fetch = async (_url, options) => {
    if (options.method !== 'POST') return reply(initial, tag);
    saved.push({ document: JSON.parse(options.body), tag: options.headers['If-Match'] });
    return reply({ ok: true }, '"second"');
  };
  const sessionStorage = {
    getItem: () => stored,
    setItem: (_k, s) => { stored = s; },
    removeItem: () => { stored = null; },
  };
  const api = vm.runInNewContext(source + '\nmapProgress;', {
    fetch, sessionStorage, AbortSignal, TextEncoder, setTimeout, clearTimeout,
  });
  const notes = api.notes({
    error: (message) => errors.push(message),
    update: (data) => updates.push(structuredClone(data)),
    maxBytes: 32768,
  });
  return { saved, errors, updates, notes, pending: () => JSON.parse(stored) };
}

test('An edit in the same tick as an idle flush is sent immediately', async () => {
  const { saved, notes } = fixture({ pins: [] });
  await notes.refresh();
  const first = notes.flush();
  notes.change({ add: existing });
  await first;
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].document.pins, [existing]);
});

test('Invalid pending items do not hide the saved pins or block valid recovery', async () => {
  const stored = JSON.stringify([null, { rename: 'house' }, { seen: 'bad' }, { rename: 'house', name: 'Lake' }]);
  const { saved, notes, errors, updates, pending } = fixture({ pins: [existing] }, { stored });
  await notes.refresh();
  assert.equal(updates[0]?.pins[0][0], 'Lake');
  assert.deepEqual(saved[0].document.pins, [['Lake', 1, 2, 'house']]);
  assert.equal(pending(), null);
  assert.equal(errors.length, 1);
});

test('Later keystrokes replace unsent renames while retaining the last name', async () => {
  const { saved, notes, pending } = fixture({ pins: [existing] });
  await notes.refresh();
  for (const name of ['Г', 'Го', 'Гор', 'Гора']) notes.change({ rename: 'house', name });
  const queued = pending();
  await notes.flush();
  assert.deepEqual(queued, [{ rename: 'house', name: 'Гора' }]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].document.pins[0][0], 'Гора');
});

test('No client writes when remote notes are malformed or unversioned', async () => {
  for (const [initial, options] of [
    [{ pins: [existing, existing] }, {}],
    [{ pins: [existing] }, { tag: null }],
    [{ seen: [null] }, {}],
  ]) {
    const { errors, notes, saved, pending } = fixture(initial, options);
    notes.change({ add: ['B', 1, 3, 'b'] });
    await notes.flush();
    assert.equal(saved.length, 0);
    assert.equal(errors.length, 1);
    assert.equal(pending().length, 1);
  }
});

test('Invalid coordinates are rejected before displaying a pin as saved', async () => {
  const { errors, saved, notes } = fixture({});
  await notes.refresh();
  const accepted = notes.change({ add: ['Invalid', 30000, 2, 'out'] });
  await notes.flush();
  assert.equal(accepted, false);
  assert.equal(errors.length, 1);
  assert.equal(saved.length, 0);
});

test('Rapid failed flag changes restore the last server value, including the other device’s bit', async () => {
  for (const firstWriteSucceeds of [false, true]) {
    const errors = [], results = [];
    let writes = 0;
    const fetch = async (url) => {
      if (url === '/marks') return new Response('02');
      if (++writes === 1 && firstWriteSucceeds) return Response.json({ ok: true, value: 3 });
      throw Error('offline');
    };
    const api = vm.runInNewContext(source + '\nmapProgress;', { fetch, AbortSignal });
    const marks = api.marks({ catalogue: 'test', count: 2, update() {}, error: (e) => errors.push(e) });
    await marks.refresh();
    const show = (value) => results.push(value);
    await Promise.all([marks.set(1, 1, true, show), marks.set(1, 2, false, show)]);
    assert.equal(writes, 2);
    assert.equal(errors.length, firstWriteSucceeds ? 1 : 2);
    assert.deepEqual(results, [firstWriteSucceeds ? 3 : 2]);
  }
});

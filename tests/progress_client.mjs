// Invoked by test_progress.py against the native HTTP handlers on loopback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const [, , port, catalogue] = process.argv;
const request = (path, options) => fetch('http://127.0.0.1:' + port + path, options);
const script = fs.readFileSync(new URL('../web/progress.js', import.meta.url), 'utf8') + '\nmapProgress;';
const load = (fetch, storage = new Map()) =>
  vm.runInNewContext(script, {
    fetch, AbortSignal, TextEncoder, setTimeout, clearTimeout,
    sessionStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
  });

const errors = [];
const error = (s) => errors.push(s);
const ui = () => {
  let latest;
  const server = load(request).notes({ maxBytes: 32768, update: (doc) => (latest = doc), error });
  return { server, view: () => latest };
};
const read = async () => (await request('/notes')).json();
const a = ui(), b = ui();
await Promise.all([a.server.refresh(), b.server.refresh()]);
a.server.change({ add: ['Home', 1, 2, 'a'] });
b.server.change({ add: ['Park', 1, 2, 'b'] });
await Promise.all([a.server.flush(), b.server.flush()]);
assert.deepEqual((await read()).pins.map((r) => r[0]).sort(), ['Home', 'Park']);
await Promise.all([a.server.refresh(), b.server.refresh()]);
a.server.change({ remove: 'a' });
await a.server.flush();
b.server.change({ rename: 'a', name: 'Old pin' });
b.server.change({ rename: 'b', name: 'City park' });
await b.server.flush();
assert.deepEqual((await read()).pins, [['City park', 1, 2, 'b']]);

// The same mission was seen by different players on two devices.
a.server.change({ seen: [['Mission', 1, 4, 5, 1, 'M', '']] });
b.server.change({ seen: [['Mission', 2, 4, 5, 1, 'M', '']] });
await Promise.all([a.server.flush(), b.server.flush()]);
assert.equal((await read()).seen[0][1], 3);

const pending = new Map();
let blocked = true;
const flaky = load((path, opts) =>
  blocked && opts?.method === 'POST' ? Promise.reject(Error('offline')) : request(path, opts), pending);
const editing = flaky.notes({ maxBytes: 32768, update() {}, error });
await editing.refresh();
editing.change({ rename: 'b', name: 'Парк' });
await editing.flush();
assert.equal(pending.size, 1);
assert.equal(errors.pop(), 'Could not save that on the PS5.');
blocked = false;
const recovered = load(request, pending).notes({ maxBytes: 32768, update() {}, error });
await recovered.refresh();
assert.equal((await read()).pins[0][0], 'Парк');
assert.equal(pending.size, 0);

// A pre-existing 201st pin survives a refresh and the next edit.
const response = await request('/notes');
const pins = Array.from({ length: 201 }, (_, i) => ['Pin ' + i, i, i]);
const seeded = await request('/notes', {
  method: 'POST', headers: { 'If-Match': response.headers.get('ETag'), 'X-Leonida': '1' },
  body: JSON.stringify({ pins }),
});
assert.ok(seeded.ok);
await a.server.refresh();
assert.equal(a.view().pins.length, 201);
a.server.change({ rename: a.view().pins[200][3], name: 'Новый' });
await a.server.flush();
assert.equal((await read()).pins[200][0], 'Новый');
assert.equal(a.server.change({ add: ['я'.repeat(14000), 1, 1, 'too big'] }), false);
assert.equal(errors.pop(), 'Too much to save.');
assert.equal((await read()).pins.length, 201);

const options = { catalogue, count: 2116, update() {}, error };
const first = load(request).marks(options), second = load(request).marks(options);
const received = [];
await Promise.all([
  first.set(998, 1, true, (v) => received.push(v)),
  second.set(998, 2, true, (v) => received.push(v)),
]);
assert.equal((await (await request('/marks')).text())[998], '3');
assert.ok(received.includes(3));
const results = [];
await Promise.all([true, false, true].map((enabled) => first.set(8, 1, enabled, (v) => results.push(v))));
assert.deepEqual(results, [1]);
assert.equal((await (await request('/marks')).text())[8], '1');
assert.deepEqual(errors, []);

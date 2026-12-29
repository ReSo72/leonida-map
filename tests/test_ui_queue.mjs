import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web/menu_queue.js', import.meta.url), 'utf8');
const row = { id: 'speed', kind: 'number', label: 'Speed', value: 1 };
const page = { title: 'Test', rows: [row] };

const menu = async (reply) => {
  const requests = [];
  const fetch = async (url, options) => {
    const body = options?.body ? JSON.parse(options.body) : null;
    requests.push({ url, body });
    const result = requests.length === 1 ? page : await reply(url, body);
    return { ok: true, json: async () => structuredClone(result) };
  };
  const client = vm.runInNewContext(source + '\ncreateMenuQueue()', { fetch, AbortSignal });
  await client.load([], true);
  return { client, requests };
};

test('A session change cancels queued commands and discards late replies', async () => {
  const first = Promise.withResolvers();
  const { client, requests } = await menu(() => first.promise);
  const a = client.change([], row, 2);
  const b = client.change([], row, 3);
  client.reset();
  first.resolve({ ok: true });
  assert.equal((await a).cancelled, true);
  assert.equal((await b).cancelled, true);
  assert.equal(requests.length, 2);
  assert.equal(client.known.size, 0);
  assert.equal(client.busy, false);
});

test('Queued commands execute in strict FIFO order', async () => {
  const sent = [];
  const { client } = await menu((url, body) => {
    if (url === '/set') {
      sent.push(body.value);
      return { ok: true };
    }
    return { ...page, rows: [{ ...row, value: sent.at(-1) ?? 1 }] };
  });
  await Promise.all([client.change([], row, 1), client.change([], row, 2), client.change([], row, 3)]);
  assert.deepEqual(sent, [1, 2, 3]);
  assert.equal(client.known.get('').rows[0].value, 3);
});

test('A replacement row cannot receive a queued command meant for a different row', async () => {
  const { client, requests } = await menu((url) =>
    url === '/set' ? { ok: true } : { ...page, rows: [{ ...row, label: 'Other' }] },
  );
  const a = client.change([], row, 2);
  const b = client.change([], row, 3);
  await a;
  const second = await b;
  assert.equal(second.ok, false);
  assert.equal(second.message, 'The rows changed. Try again.');
  assert.equal(requests.length, 3);
  assert.equal(client.known.get('').rows[0].label, 'Other');
});

test('An invalid page response keeps the previous complete menu', async () => {
  for (const urgent of [true, false]) {
    const replies = [{ title: 'Broken', rows: [null] }, null];
    const { client } = await menu(() => replies.shift());
    const previous = client.known.get('');
    assert.equal((await client.load([], urgent)).ok, false);
    assert.equal(client.known.get(''), previous);
    assert.equal((await client.load([], urgent)).ok, false);
    assert.equal(client.known.get(''), previous);
  }
});

test('An urgent change invalidates an older background response before cache publication', async () => {
  const first = Promise.withResolvers();
  let refreshed = false;
  const { client, requests } = await menu((url) => {
    if (url === '/set') return { ok: true };
    if (!refreshed) {
      refreshed = true;
      return first.promise;
    }
    return { ...page, rows: [{ ...row, value: 2 }] };
  });
  const slow = client.load([], false);
  const action = client.change([], row, 2);
  first.resolve({ ...page, rows: [{ ...row, value: 99 }] });
  assert.equal((await slow).cancelled, true);
  await action;
  assert.deepEqual(
    requests.slice(1).map((r) => r.url),
    ['/menu?p=', '/set', '/menu?p='],
  );
  assert.equal(client.known.get('').rows[0].value, 2);
});

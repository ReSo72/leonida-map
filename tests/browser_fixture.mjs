// Shared loopback endpoints for UI tests with synthetic game and menu state.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT, buildPageInTmp, startChrome } from './browser_chrome.mjs';

/* Minimal valid 1x1 transparent PNG (67 bytes) */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createMockServer(html, initial) {
  const font = fs.readFileSync(path.join(ROOT, 'web', 'archivo-latin.woff2'));
  const state = {
    marks: '0'.repeat(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/place_labels.json'), 'utf8')).length),
    notes: { seen: [], pins: [] },
    pos: [-1900, 600, 12, 0.2],
    stars: 2,
    cash: 15600,
    time: [11, 23],
    live: {
      shown: 0,
      text: '',
      marks: [
        [1001, 0xd2cb22a7, 0, -1900, 600, 'Jason', 0],
        [1002, 0x3b35325d, 0, -1800, 650, 'Heist Prep', 0],
      ],
    },
    rowDelayMs: 0,
    menuDelayMs: 0,
    picDelayMs: 0,
    rowLog: [],
    menuLog: [],
    picLog: [],
    pages: {},
    onAction: null,
    onMenu: null,
    onPic: null,
  };

  function resetPages() {
    state.pages = {
      '': {
        title: 'Main Menu',
        rows: [
          { id: 'speed', kind: 'number', label: 'Speed', value: 0, min: 0, max: 20, step: 1 },
          { id: 'trigger_a', kind: 'action', label: 'Trigger A' },
          { id: 'trigger_b', kind: 'action', label: 'Trigger B' },
          { id: 'trigger_c', kind: 'action', label: 'Trigger C' },
          { id: 'god_mode', kind: 'toggle', label: 'God mode', value: false },
          { id: 'weapon_editor', kind: 'page', label: 'Weapon Editor' },
          { id: 'weather_menu', kind: 'page', label: 'Weather Menu' },
          { id: 'vehicle_menu', kind: 'page', label: 'Vehicle Menu' },
          { id: 'pictures_list', kind: 'page', label: 'Pictures List', changes: true },
        ],
      },
      weapon_editor: {
        title: 'Weapon Editor',
        rows: [
          { id: 'barrel', kind: 'action', label: 'Barrel' },
          { id: 'light', kind: 'toggle', label: 'Light', value: false },
        ],
      },
      weather_menu: {
        title: 'Weather Menu',
        rows: [
          { id: 'clear', kind: 'action', label: 'Clear' },
          { id: 'intensity', kind: 'choice', label: 'Intensity', value: 0, names: ['Light', 'Heavy'] },
        ],
      },
      vehicle_menu: {
        title: 'Vehicle Menu',
        rows: [
          { id: 'repair', kind: 'action', label: 'Repair' },
          { id: 'class', kind: 'choice', label: 'Class', value: 0, names: ['Super', 'Muscle'] },
        ],
      },
      pictures_list: {
        title: 'Pictures List',
        changes: true,
        rows: Array.from({ length: 16 }, (_, i) => ({
          id: `car_${i + 1}`,
          kind: 'action',
          label: `Car ${i + 1}`,
          picture: `0x${(0x1000 + i).toString(16)}`,
        })),
      },
    };
  }
  resetPages();
  Object.assign(state, initial);

  const wait = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (url.pathname === '/font.woff2') {
      res.writeHead(200, { 'Content-Type': 'font/woff2' });
      return res.end(font);
    }
    if (url.pathname === '/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          need: '',
          trainer: true,
          tiles: true,
          pos: state.pos,
          stars: state.stars,
          cash: state.cash,
          time: state.time,
        }),
      );
    }
    if (url.pathname === '/live') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(state.live));
    }
    if (url.pathname === '/marks') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(state.marks);
    }
    if (url.pathname === '/mark') {
      if (state.failMark) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, value: 1 }));
    }
    if (url.pathname === '/notes') {
      if (req.method === 'POST') {
        req.resume();
        if (state.failNotes) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"0000000000000002"' });
        return res.end(JSON.stringify({ ok: true }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"0000000000000001"' });
      return res.end(JSON.stringify(state.notes));
    }
    if (url.pathname === '/text') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ text: '' }));
    }
    if (url.pathname.startsWith('/t/')) {
      res.writeHead(404);
      return res.end();
    }
    if (url.pathname === '/menu') {
      const p = url.searchParams.get('p') ?? '';
      state.menuLog.push(p);
      const custom = state.onMenu ? await state.onMenu(p, url) : null;
      await wait(state.menuDelayMs);
      const body = custom || state.pages[p] || { ok: false, message: 'No page' };
      res.writeHead(custom || state.pages[p] ? 200 : 404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(body));
    }
    if (url.pathname === '/set' || url.pathname === '/press') {
      const op = url.pathname.slice(1);
      const raw = await readRequestBody(req);
      const payload = JSON.parse(raw || '{}');
      const p = payload.path ?? '';
      const row = payload.row;
      const value = payload.value;
      state.rowLog.push({ op, path: p, row, value });
      await wait(state.rowDelayMs);
      const page = state.pages[p];
      if (state.failRowProblem) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, message: state.failRowProblem }));
      }
      if (state.onAction) {
        const custom = await state.onAction({ op, path: p, row, value, page });
        if (custom !== undefined) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(custom));
        }
      }
      const target = page?.rows?.find((r) => r.id === row);
      if (target && value !== undefined) target.value = value;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (url.pathname === '/pic') {
      const n = url.searchParams.get('n') || '';
      state.picLog.push(n);
      if (state.onPic) {
        const handled = await state.onPic(n, req, res, TINY_PNG);
        if (handled) return;
      }
      await wait(state.picDelayMs);
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(TINY_PNG);
    }
    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        state,
        resetPages,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(r);
          }),
      });
    });
  });
}

export async function startFixture(initial = {}) {
  const built = buildPageInTmp();
  let mock;
  try {
    mock = await createMockServer(built.html, initial);
    const chrome = await startChrome();
    return { mock, chrome };
  } catch (error) {
    if (mock) await mock.close();
    throw error;
  } finally {
    fs.rmSync(built.tmp, { recursive: true, force: true });
  }
}

export async function stopFixture(chrome, mock) {
  try {
    await chrome?.close();
  } finally {
    await mock?.close();
  }
}

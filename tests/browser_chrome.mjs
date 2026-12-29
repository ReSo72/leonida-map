import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_BIN = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) =>
  fs.existsSync(p),
);

export function buildPageInTmp() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leonida-ui-e2e-'));
  const outDir = path.join(tmp, 'build');
  try {
    execFileSync('python3', ['-B', path.join(ROOT, 'tools', 'build_page.py')], {
      cwd: ROOT,
      env: { ...process.env, LEONIDA_BUILD: outDir },
      stdio: 'pipe',
    });
    const html = fs.readFileSync(path.join(outDir, 'page.html'), 'utf8');
    return { tmp, html };
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('close', () => {
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error('Browser connection closed during a test'));
      }
      this.pending.clear();
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Timed out waiting for Chromium method ' + method));
      }, 20000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS evaluation failed',
      );
    }
    return res.result?.value;
  }
  close() {
    this.ws.close();
  }
}

const activeCleanups = new Set();
function registerCleanup(fn) {
  activeCleanups.add(fn);
  return () => activeCleanups.delete(fn);
}
function runAllCleanups() {
  for (const fn of [...activeCleanups]) {
    try {
      fn();
    } catch {}
  }
}
process.on('exit', runAllCleanups);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    runAllCleanups();
    process.exit(128 + (sig === 'SIGINT' ? 2 : 15));
  });
}

export async function startChrome() {
  assert.ok(CHROME_BIN, 'Headless Chrome binary not found');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leonida-chrome-'));
  const proc = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--disable-background-networking',
      '--disable-component-update',
      '--no-first-run',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    {
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: true,
      env: { ...process.env, TMPDIR: userDataDir },
    },
  );
  const running = () => proc.pid && proc.exitCode === null && proc.signalCode === null;
  const stopProcess = () => {
    proc.stderr.destroy();
    try {
      if (running()) process.kill(-proc.pid, 'SIGKILL');
    } catch {}
  };
  const removal = { recursive: true, force: true, maxRetries: 5, retryDelay: 50 };
  const unregister = registerCleanup(() => {
    stopProcess();
    fs.rmSync(userDataDir, removal);
  });
  async function cleanup() {
    stopProcess();
    // Chrome helpers can finish writing profile files after the main process exits.
    // The async API retries a nonempty directory and surfaces a persistent error.
    await fs.promises.rm(userDataDir, removal);
    unregister();
  }
  let wsBrowserUrl;
  try {
    wsBrowserUrl = await new Promise((resolve, reject) => {
      let stderr = '';
      const timer = setTimeout(() => reject(new Error('Chrome startup timeout: ' + stderr)), 15000);
      proc.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk.toString()).slice(-4096);
        const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited early (${code}): ${stderr}`));
      });
    });
  } catch (err) {
    await cleanup();
    throw err;
  }
  const port = new URL(wsBrowserUrl).port;
  return {
    port,
    async newPage(width = 1280, height = 720) {
      const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then(
        (r) => r.json(),
      );
      const client = new CDPClient(target.webSocketDebuggerUrl);
      try {
        await client.send('Page.enable');
        await client.send('Runtime.enable');
        await client.send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: width <= 760,
        });
      } catch (err) {
        client.close();
        await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
        throw err;
      }
      return {
        client,
        targetId: target.id,
        async setViewport(w, h) {
          await client.send('Emulation.setDeviceMetricsOverride', {
            width: w,
            height: h,
            deviceScaleFactor: 1,
            mobile: w <= 760,
          });
        },
        async goto(url, beforeLoadScript = '') {
          let scriptId = null;
          if (beforeLoadScript) {
            const added = await client.send('Page.addScriptToEvaluateOnNewDocument', {
              source: beforeLoadScript,
            });
            scriptId = added.identifier;
          }
          try {
            await client.send('Page.navigate', { url });
            await client.eval(`new Promise((resolve, reject) => {
              const end = Date.now() + 10000;
              function check() {
                if (document.readyState === 'complete' && typeof filter === 'function') return resolve();
                if (Date.now() > end) return reject(new Error('Map page did not finish loading'));
                setTimeout(check, 25);
              }
              check();
            })`);
          } finally {
            if (scriptId) {
              await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId }).catch(() => {});
            }
          }
        },
        async close() {
          client.close();
          await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
        },
      };
    },
    async close() {
      if (running()) {
        await new Promise((resolve) => {
          const timeout = setTimeout(resolve, 1500);
          proc.once('close', () => {
            clearTimeout(timeout);
            resolve();
          });
          proc.kill('SIGTERM');
        });
      }
      await cleanup();
    },
  };
}

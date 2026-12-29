// Launched by test_progress.py. Both tabs use the real generated map and the
// same temporary C store. The server supplies a fixed position and no missions.
import assert from 'node:assert/strict';
import { startChrome } from './browser_chrome.mjs';

const base = 'http://127.0.0.1:' + process.argv[2];
const chrome = await startChrome();
const readPins = async () => (await (await fetch(base + '/notes')).json()).pins || [];
async function waitFor(check, detail) {
  const end = Date.now() + 5000;
  do {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  } while (Date.now() < end);
  throw Error(detail);
}

const pages = [];
try {
  for (let i = 0; i < 2; i++) {
    const tab = await chrome.newPage();
    pages.push(tab);
    await tab.goto(base + '/', "localStorage.leonidaLang='ru';");
    await waitFor(() => tab.client.eval('!!me'), 'No position');
    const selection = await tab.client.eval(`(async () => {
      await refreshProgress();
      document.querySelector('[data-t="places"]').click();
      const li = [...$('list').children].find((el) => el.querySelector('b')?.textContent === 'Juice Loose');
      li.querySelector('button').click();
      return [sel.id, sel.m];
    })()`);
    assert.deepEqual(selection, [998, 0]);
  }
  const [a, b] = pages.map((page) => page.client);
  const flags = async () => (await (await fetch(base + '/marks')).text())[998];
  await a.eval("$('star').click()");
  await waitFor(async () => (await flags()) === '1', 'Star was not saved');
  assert.equal(await b.eval('sel.m'), 0, 'Second tab must still see the previous value');
  await b.eval("$('got').click()");
  await waitFor(async () => (await flags()) === '3', 'Setting found removed the star');

  // Reload before pinning so both tabs return to the same map centre.
  for (const tab of pages) {
    await tab.goto(base + '/');
    await waitFor(() => tab.client.eval('!!me && all[998].m === 3'), 'Reload lost a flag');
    const point = await tab.client.eval(`(async () => {
      await refreshProgress();
      document.querySelector('[data-t="live"]').click();
      $('map').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      return [sel.x, sel.y, pins.length, $('star').hidden];
    })()`);
    assert.deepEqual(point, [-1900, 600, 0, false]);
  }
  await Promise.all([a, b].map((client) => client.eval("$('star').click()")));
  await waitFor(async () => (await readPins()).length === 2, 'One concurrent pin was dropped');
  const ids = await Promise.all([a, b].map((client) => client.eval('sel.pinId')));
  assert.equal(new Set(ids).size, 2);

  // Navigate immediately after editing, before the 300 ms rename timer.
  for (const [i, name] of ['Точка А', 'Точка Б'].entries()) {
    const tab = pages[i];
    await tab.client.eval(`$('pn').value = ` + JSON.stringify(name) +
      "; $('pn').dispatchEvent(new Event('input'))");
    await tab.goto(base + '/');
    await waitFor(async () => (await readPins()).some((pin) => pin[3] === ids[i] && pin[0] === name),
      'A reload lost the pending pin name');
  }
  for (const { client } of pages) {
    const names = await client.eval(`(async () => {
      await refreshProgress();
      document.querySelector('[data-t="saved"]').click();
      return [...$('list').querySelectorAll('b')].map((el) => el.textContent);
    })()`);
    assert.deepEqual(names.sort(), ['Juice Loose', 'Точка А', 'Точка Б']);
  }
} finally {
  await Promise.allSettled(pages.map((page) => page.close()));
  await chrome.close();
}

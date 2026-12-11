import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { serve } from '../tools/serve.mjs';
import { openChromium } from './chromium.mjs';

let server;
let chromium;

before(async () => {
  server = await serve();
  chromium = await openChromium();
});

after(async () => {
  if (chromium) await chromium.close();
  if (server) await server.close();
});

function selectText(start, end = start) {
  return '(() => {const el = document.querySelector("#editor"); el.focus(); el.setSelectionRange('
    + start + ', ' + end + '); return el.value;})()';
}

test('Chromium generates trusted candidate updates and retains a separate formal preview', async () => {
  const page = await chromium.page(server.url);
  try {
    await page.evaluate('window.imeEvents = []; for (const type of ["compositionstart","compositionupdate","compositionend"]) document.querySelector("#editor").addEventListener(type, e => imeEvents.push({type:e.type,text:e.data,native:e.isTrusted}));');
    const original = await page.evaluate(selectText(0));
    await page.compose('河');
    await page.until('document.querySelector(".proof-candidate")?.textContent === "河"');
    assert.equal(await page.evaluate('document.querySelector("#formal-proof .proof-line").textContent.startsWith("春潮")'), true);
    await page.compose('河口');
    await page.until('document.querySelector(".proof-candidate")?.textContent === "河口"');
    await page.insert('河口');
    await page.until('document.querySelector("#formal-proof .proof-line").textContent.startsWith("河口春潮")');
    assert.equal(await page.evaluate('document.querySelector("#editor").value'), '河口' + original);
    const events = await page.evaluate('imeEvents');
    assert.equal(events[0].type, 'compositionstart');
    assert.ok(events.some((event) => event.type === 'compositionend' && event.text === '河口'));
    assert.ok(events.filter((event) => event.type !== 'compositionend').every((event) => event.native), JSON.stringify(events));
  } finally {
    await page.close();
  }
});

test('opening a long sample reports real candidate frame timing and request transfer', async () => {
  const page = await chromium.page(server.url);
  try {
    await page.evaluate('document.querySelector("#sample").value="long"; document.querySelector("#sample").dispatchEvent(new Event("change"));');
    await page.evaluate(selectText(4));
    await page.compose('长稿');
    await page.until('document.querySelector("#frame-rows [data-frame-event]")');
    const metrics = await page.evaluate('({count:document.querySelectorAll("#candidate-proof .proof-line").length, prompt:document.querySelector("#preview-meter").textContent, entries:performance.getEntriesByType("resource").filter(e => e.name.includes("/input/")).map(e => ({url:e.name,bytes:e.encodedBodySize}))})');
    assert.equal(metrics.count, 353);
    assert.match(metrics.prompt, /含候选.*ms/);
    assert.ok(metrics.entries.some((entry) => entry.url.endsWith('/input/session.js') && entry.bytes > 0));
    await page.compose('');
  } finally {
    await page.close();
  }
});

test('selected sample accepts ordinary edits and stores them across reuse', async () => {
  const page = await chromium.page(server.url);
  try {
    await page.evaluate(selectText(0));
    await page.insert('复校。');
    await page.until('document.querySelector("#formal-proof .proof-line").textContent.startsWith("复校。")');
    await page.click('#save-draft');
    await page.click('#reset-sample');
    assert.equal(await page.evaluate('document.querySelector("#editor").value.startsWith("复校。")'), false);
    await page.click('#open-draft');
    assert.equal(await page.evaluate('document.querySelector("#editor").value.startsWith("复校。")'), true);
  } finally {
    await page.close();
  }
});

test('a hover-only candidate is not saved into the working draft body', async () => {
  const page = await chromium.page(server.url);
  try {
    const original = await page.evaluate(selectText(0));
    await page.compose('仅停留候选');
    await page.until('document.querySelector(".proof-candidate")?.textContent === "仅停留候选"');
    assert.equal(await page.evaluate('document.querySelector("#editor").value'), '仅停留候选' + original);
    await page.click('#save-draft');
    await page.click('#reset-sample');
    await page.click('#open-draft');
    await page.until('document.querySelector("#editor")?.value');
    const reopened = await page.evaluate('document.querySelector("#editor").value');
    assert.equal(reopened, original);
    assert.equal(reopened.includes('仅停留候选'), false);
    assert.equal(await page.evaluate('document.querySelector("#floating-candidate").hidden'), true);
  } finally {
    await page.close();
  }
});

test('saved clips reopen with their excerpt and source, and stale selections stay pending review', async () => {
  const page = await chromium.page(server.url);
  try {
    await page.evaluate(selectText(0, 2));
    assert.equal(await page.evaluate('document.querySelector("#editor").value.slice(0, 2)'), '春潮');
    await page.click('#save-clip');
    await page.until('document.querySelector("[data-open-clip] strong")?.textContent === "春潮"');
    assert.match(await page.evaluate('document.querySelector("[data-open-clip] small:last-child").textContent'), /原选区相符/);
    await page.evaluate(selectText(0));
    await page.insert('定稿改动');
    await page.until('document.querySelector("#formal-proof .proof-line").textContent.startsWith("定稿改动")');
    await page.click('#save-draft');
    await page.click('#reset-sample');
    await page.click('#open-draft');
    await page.until('document.querySelector("[data-open-clip] strong")?.textContent === "春潮"');
    const row = await page.evaluate('(() => {const host = document.querySelector("[data-open-clip]"); return {text: host.querySelector("strong").textContent, meta: host.querySelector("small").textContent, state: host.querySelector("small:last-child").textContent};})()');
    assert.equal(row.text, '春潮');
    assert.match(row.meta, /夜间校读/);
    assert.match(row.state, /待复核/);
    const before = await page.evaluate('({start: document.querySelector("#editor").selectionStart, value: document.querySelector("#editor").value})');
    await page.click('[data-open-clip]');
    const after = await page.evaluate('({start: document.querySelector("#editor").selectionStart, value: document.querySelector("#editor").value, message: document.querySelector("#review-status").textContent})');
    assert.equal(after.value, before.value);
    assert.equal(after.start, before.start);
    assert.match(after.message, /待复核/);
  } finally {
    await page.close();
  }
});

test('a matching clip opens the original selection and the draft restores the reading position', async () => {
  const page = await chromium.page(server.url);
  try {
    await page.evaluate(selectText(0, 2));
    await page.click('#save-clip');
    await page.until('document.querySelector("[data-open-clip]")');
    await page.evaluate(selectText(5, 5));
    await page.click('#save-draft');
    await page.click('#reset-sample');
    await page.click('#open-draft');
    await page.until('document.querySelector("[data-open-clip]")');
    assert.deepEqual(await page.evaluate('({start: document.querySelector("#editor").selectionStart, end: document.querySelector("#editor").selectionEnd})'), { start: 5, end: 5 });
    await page.click('[data-open-clip]');
    await page.until('document.querySelector("#review-status").textContent.includes("已打开节选位置")');
    assert.deepEqual(await page.evaluate('({start: document.querySelector("#editor").selectionStart, end: document.querySelector("#editor").selectionEnd})'), { start: 0, end: 2 });
  } finally {
    await page.close();
  }
});

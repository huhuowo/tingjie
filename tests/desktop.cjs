'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {_electron} = require('playwright-core');
const demo = require('../app/data/900.json');
const {answers} = require('../app/data/900-review.json');

async function run() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tingjie-smoke-'));
  const env = {...process.env, CET6_TEST_DATA:profile, CET6_TEST_HIDDEN:'1'};
  delete env.ELECTRON_RUN_AS_NODE;
  const options = {
    executablePath:process.env.TINGJIE_TEST_EXE || process.env.TINGJIE_ELECTRON || require('electron'),
    args:process.env.TINGJIE_TEST_EXE ? [] : [path.resolve(__dirname, '../app')], env,
  };
  let app;
  const errors = [];
  async function openApp() {
    app = await _electron.launch(options);
    const page = await app.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForFunction(() => Number.isFinite(document.querySelector('audio').duration));
    await page.setViewportSize({width:1200, height:800});
    return page;
  }
  try {
    let page = await openApp();
    const first = await page.evaluate(() => window.cet6.load());
    assert.equal(first.pack.id, demo.id);
    assert.equal(first.review, null);
    assert.equal(first.state.history.length, 0);
    assert.equal(new URL(first.audioUrl).protocol, 'file:');
    await page.locator('#pack-title').waitFor({state:'visible'});
    if (process.env.TINGJIE_SCREENSHOT) {
      const image = path.resolve(process.env.TINGJIE_SCREENSHOT);
      fs.mkdirSync(path.dirname(image), {recursive:true});
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:image, animations:'disabled'});
    }
    await page.click('#toggle-play');
    await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.25);
    await page.click('#toggle-play');
    for (const {id} of demo.questions) {
      await page.check('input[name="q' + id + '"][value="' + answers[id] + '"]');
    }
    await page.click('#submit');
    await page.locator('#result').waitFor({state:'visible'});
    const question = demo.questions[0].id;
    const note = 'Replay the explanation after class.';
    await page.fill('#note-' + question, note);
    await page.waitForFunction(async ({question, note}) => {
      const snapshot = await window.cet6.load();
      return snapshot.state.active.notes[question] === note;
    }, {question, note});
    await app.close();
    app = null;
    page = await openApp();
    const saved = await page.evaluate(() => window.cet6.load());
    assert.equal(saved.locked, false);
    assert.equal(saved.selectedPackId, demo.id);
    assert.deepEqual(saved.state.active.answers, answers);
    assert.equal(saved.history[0].score, demo.questions.length);
    assert.equal(await page.inputValue('#note-' + question), note);
    assert.deepEqual(errors, []);
    console.log('PASS offline audio, submission, review note and restart');
  } finally {
    try {
      if (app) await app.close();
    } finally {
      fs.rmSync(profile, {recursive:true, force:true, maxRetries:4, retryDelay:200});
    }
  }
}

run().catch(error => {console.error(error); process.exitCode = 1;});

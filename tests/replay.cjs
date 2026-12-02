'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {_electron} = require('playwright-core');
const catalog = require('../app/data/catalog.json');

const lessonId = catalog.some(row => row.id === '900') ? '900' : '029';
const lesson = require('../app/data/' + lessonId + '.json');
const {answers, evidenceClips} = require('../app/data/' + lessonId + '-review.json');
const question = lesson.questions[0].id;
const evidence = evidenceClips[question];
const personal = {start:Math.ceil(evidence.start) + 1, end:Math.ceil(evidence.start) + 3};
const ownButton = '[data-play-clip="' + question + '"]';
const saveButton = '[data-save-clip="' + question + '"]';
const removeButton = '[data-delete-clip="' + question + '"]';
const materialButton = '[data-evidence-clip="' + question + '"]';
const load = page => page.evaluate(() => window.cet6.load());

async function waitForLesson(page, id) {
  await page.waitForFunction(id => {
    const audio = document.querySelector('#audio');
    return document.querySelector('#pack-tag').textContent === id &&
      audio.currentSrc.endsWith('/' + id + '.mp3') && Number.isFinite(audio.duration) &&
      !document.querySelector('#toggle-play').disabled;
  }, id);
}

async function seekWhilePaused(page, seconds) {
  const timeline = page.locator('#playback-position');
  await timeline.press('Home');
  for (let step = 0; step < seconds; step++) await timeline.press('ArrowRight');
  await page.waitForFunction(seconds => {
    const audio = document.querySelector('#audio');
    return audio.paused && !audio.seeking && Math.abs(audio.currentTime - seconds) < .12;
  }, seconds);
}

async function bindPersonalRange(page) {
  await seekWhilePaused(page, personal.start);
  await page.click('#mark-a');
  await seekWhilePaused(page, personal.end);
  await page.click('#mark-b');
  await page.click(saveButton);
  await page.locator(ownButton).waitFor({state:'visible'});
  const saved = await load(page);
  assert.deepEqual(saved.state.active.clips, {[question]:personal});
  const submitted = saved.history.find(attempt => attempt.id === saved.state.active.id);
  assert.deepEqual(submitted.clips, saved.state.active.clips);
}

async function waitForPlayback(page, range) {
  await page.waitForFunction(({start, end}) => {
    const audio = document.querySelector('#audio');
    return !audio.paused && !audio.seeking && audio.currentTime > start + .05 && audio.currentTime < end;
  }, range);
}

async function waitForFinish(page, range, repeats) {
  await page.waitForFunction(({end, repeats}) => {
    const audio = document.querySelector('#audio');
    const status = document.querySelector('#clip-status').textContent;
    return audio.paused && Math.abs(audio.currentTime - end) < .12 &&
      status.includes('回听完成') && status.includes(repeats + '/' + repeats);
  }, {end:range.end, repeats});
  assert.ok(await page.locator('#clip-stop').isHidden());
}

async function takeScreenshot(app, page, imagePath) {
  const image = path.resolve(imagePath);
  fs.mkdirSync(path.dirname(image), {recursive:true});
  const window = await app.browserWindow(page);
  const volume = page.locator('#volume');
  const priorVolume = await volume.inputValue();
  assert.ok(await page.locator('#audio').evaluate(audio => audio.paused));
  try {
    await volume.selectOption('100');
    // A hidden Windows window can process input without painting a screenshot.
    await window.evaluate(win => win.showInactive());
    await page.waitForFunction(() => document.visibilityState === 'visible');
    await page.evaluate(() => document.fonts.ready);
    await page.locator(ownButton).scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const selector of [materialButton, ownButton]) {
      const box = await page.locator(selector).boundingBox();
      const viewport = page.viewportSize();
      assert.ok(box && box.y >= 0 && box.y + box.height <= viewport.height, selector + ' visible in screenshot');
    }
    await page.screenshot({path:image, animations:'disabled'});
  } finally {
    await volume.selectOption(priorVolume);
    await window.evaluate(win => win.hide());
    await window.dispose();
  }
}

async function run() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tingjie-replay-'));
  const env = {...process.env, CET6_TEST_DATA:profile, CET6_TEST_HIDDEN:'1'};
  delete env.ELECTRON_RUN_AS_NODE;
  const executable = process.env.TINGJIE_TEST_EXE || process.env.CET6_TEST_EXE;
  const options = {
    executablePath:executable || process.env.TINGJIE_ELECTRON || require('electron'),
    args:executable ? [] : [path.resolve(__dirname, '../app')], env
  };
  const errors = [];
  let app;
  async function open() {
    app = await _electron.launch(options);
    const page = await app.firstWindow();
    assert.equal(await app.evaluate(({app}) => app.getPath('userData')), profile);
    page.setDefaultTimeout(15000);
    page.on('pageerror', err => errors.push(err.message));
    await page.context().setOffline(true);
    await page.setViewportSize({width:1280, height:960});
    await page.waitForFunction(() => document.querySelector('#pack-select')?.options[0]?.value.match(/^\d{3}$/));
    if (await page.inputValue('#pack-select') !== lessonId) await page.selectOption('#pack-select', lessonId);
    await waitForLesson(page, lessonId);
    await page.selectOption('#volume', '0');
    return page;
  }

  try {
    let page = await open();
    assert.equal((await load(page)).review, null);
    assert.equal(await page.locator('[data-evidence-clip], [data-play-clip], [data-save-clip]').count(), 0);
    for (const item of lesson.questions) {
      const answer = item.id === question ? Object.keys(item.options).find(key => key !== answers[item.id]) : answers[item.id];
      await page.check('input[name="q' + item.id + '"][value="' + answer + '"]');
    }
    await page.click('#submit');
    await page.locator('#result:visible').waitFor();
    assert.equal(await page.locator('[data-evidence-clip]').count(), Object.keys(evidenceClips).length);
    assert.ok(await page.locator(saveButton).isDisabled());
    assert.equal(await page.locator(ownButton).count(), 0);
    const attemptId = (await load(page)).state.active.id;
    await page.selectOption('#clip-repeat', '1');
    await page.click(materialButton);
    await waitForPlayback(page, evidence);
    await waitForFinish(page, evidence, 1);
    await bindPersonalRange(page);
    const screenshot = process.env.TINGJIE_REPLAY_SCREENSHOT || process.env.CET6_REPLAY_SCREENSHOT;
    if (screenshot) await takeScreenshot(app, page, screenshot);

    await app.close();
    app = null;
    page = await open();
    assert.deepEqual((await load(page)).state.active.clips, {[question]:personal});
    await page.selectOption('#clip-repeat', '3');
    await page.click(ownButton);
    for (let pass = 1; pass <= 3; pass++) {
      await page.waitForFunction(pass => document.querySelector('#clip-status').textContent.includes('第 ' + pass + '/3 遍'), pass);
      await waitForPlayback(page, personal);
    }
    await waitForFinish(page, personal, 3);

    await page.selectOption('#clip-repeat', 'infinite');
    await page.click(ownButton);
    await waitForPlayback(page, personal);
    await page.click('#clip-stop');
    assert.ok(await page.locator('#audio').evaluate(a => a.paused));
    assert.ok(await page.locator('#clip-stop').isHidden());

    await page.click(ownButton);
    await waitForPlayback(page, personal);
    const slider = page.locator('#playback-position');
    await slider.scrollIntoViewIfNeeded();
    const box = await slider.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * .65, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .8, y, {steps:5});
    await page.mouse.up();
    await page.waitForFunction(() => {
      const audio = document.querySelector('#audio');
      return audio.paused && audio.currentTime > audio.duration * .65 && document.querySelector('#clip-stop').hidden;
    });

    if (catalog.length > 1) {
      const other = catalog.find(row => row.id !== lessonId).id;
      await page.click(ownButton);
      await waitForPlayback(page, personal);
      await page.selectOption('#pack-select', other);
      await waitForLesson(page, other);
      assert.deepEqual((await load(page)).state.active.clips, {});
      assert.ok(await page.locator('#audio').evaluate(a => a.paused && a.currentTime < .2));
      assert.ok(await page.locator('#clip-stop').isHidden());
      await page.selectOption('#pack-select', lessonId);
      await waitForLesson(page, lessonId);
      assert.deepEqual((await load(page)).state.active.clips, {[question]:personal});
    }

    await page.click(removeButton);
    await page.locator(ownButton).waitFor({state:'detached'});
    const deleted = await load(page);
    assert.deepEqual(deleted.state.active.clips, {});
    assert.deepEqual(deleted.history.find(a => a.id === attemptId).clips, {});
    await bindPersonalRange(page);
    await page.click('#new-attempt');
    await page.click('#confirm-new-button');
    await page.locator('#result').waitFor({state:'hidden'});
    const fresh = await load(page);
    assert.notEqual(fresh.state.active.id, attemptId);
    assert.deepEqual(fresh.state.active.clips, {});
    assert.equal(fresh.review, null);
    assert.equal(await page.locator(ownButton).count(), 0);
    const practicePosition = await page.locator('#audio').evaluate(a => a.currentTime);
    await page.click('#nav-history');
    const historyClip = page.locator('[data-history-clip="' + question + '"][data-attempt-id="' + attemptId + '"]');
    await page.selectOption('#clip-repeat', '1');
    await historyClip.click();
    await waitForPlayback(page, personal);
    await waitForFinish(page, personal, 1);
    assert.deepEqual((await load(page)).state.active, fresh.state.active);
    await page.click('#back-practice');
    await page.waitForFunction(position => Math.abs(document.querySelector('#audio').currentTime - position) < .12, practicePosition);
    assert.deepEqual(errors, []);
    console.log('PASS lesson ' + lessonId + ': evidence, personal A/B, counted playback, stop/seek, persistence, deletion, history and isolation');
  } finally {
    try {
      if (app) await app.close();
    } finally {
      fs.rmSync(profile, {recursive:true, force:true, maxRetries:4, retryDelay:200});
    }
  }
}

run().catch(error => {console.error(error); process.exitCode = 1;});

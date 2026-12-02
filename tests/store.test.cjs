'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {Store, assertExternalBackupTarget} = require('../app/store.cjs');
const demo = require('../app/data/900.json');
const review = require('../app/data/900-review.json');

function createStore(t, StoreType = Store) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tingjie-unit-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const store = new StoreType(dir);
  store.load();
  return store;
}

test('the included lesson saves, submits, reopens and restores from an export', t => {
  const store = createStore(t);
  assert.equal(store.state.selectedPackId, demo.id);
  assert.equal(store.current().active.submittedAt, null);
  assert.throws(() => store.submit(), /请先完成/);
  for (const {id} of demo.questions) store.answer(id, review.answers[id]);
  store.playback(6);
  store.submit();
  const question = demo.questions[0].id;
  store.note(question, 'Listen for the reason.');
  const exported = structuredClone(store.state);
  const reopened = new Store(store.dir);
  reopened.load();
  assert.equal(reopened.locked, false);
  assert.deepEqual(reopened.current(), store.current());
  assert.equal(reopened.current().history[0].playback, 6);
  reopened.newAttempt();
  assert.deepEqual(reopened.current().active.answers, {});
  reopened.importState(exported);
  assert.deepEqual(reopened.current().active.notes, {[question]:'Listen for the reason.'});
});

test('incompatible catalogs, foreign editions and corrupted answers are rejected before replacing progress', t => {
  const store = createStore(t);
  const question = demo.questions[0].id;
  store.answer(question, 'A');
  const before = fs.readFileSync(store.file);
  const mutations = [
    state => {delete state.edition;},
    state => {state.packIds = ['foreign'];},
    state => {state.packs.foreign = state.packs[demo.id];},
    state => {state.packs[demo.id].active.answers[question] = 'E';},
  ];
  for (const mutate of mutations) {
    const backup = structuredClone(store.state);
    mutate(backup);
    assert.throws(() => store.importState(backup));
    assert.deepEqual(fs.readFileSync(store.file), before);
  }
  assert.throws(() => assertExternalBackupTarget(store.file, store.dir));
});

test('corrupt progress without a valid backup does not silently replace the original', t => {
  const store = createStore(t);
  fs.writeFileSync(store.file, 'incomplete');
  const reopened = new Store(store.dir);
  reopened.load();
  assert.equal(reopened.locked, true);
  assert.throws(() => reopened.answer(demo.questions[0].id, 'A'));
  assert.equal(fs.readFileSync(store.file, 'utf8'), 'incomplete');
});

test('adding a lesson preserves recorded progress and initializes only the new lesson', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'tingjie-catalog-'));
  t.after(() => fs.rmSync(fixture, {recursive:true, force:true}));
  function storeForCatalog(version, entries) {
    const dir = path.join(fixture, version);
    fs.mkdirSync(path.join(dir, 'data'), {recursive:true});
    fs.writeFileSync(path.join(dir, 'data', 'catalog.json'), JSON.stringify(entries));
    const storeFile = path.join(dir, 'store.cjs');
    fs.copyFileSync(require.resolve('../app/store.cjs'), storeFile);
    return require(storeFile).Store;
  }
  const firstLesson = {id:demo.id, questionIds:demo.questions.map(q => q.id)};
  const newLesson = {id:'901', questionIds:['1','2']};
  const original = createStore(t, storeForCatalog('original', [firstLesson]));
  original.answer(demo.questions[0].id, 'B');
  original.playback(7);
  const bytes = fs.readFileSync(original.file);
  const backup = JSON.parse(bytes);
  const ExpandedStore = storeForCatalog('expanded', [firstLesson, newLesson]);
  const upgraded = new ExpandedStore(original.dir);
  upgraded.load();
  assert.equal(upgraded.locked, false);
  assert.deepEqual(upgraded.current(), backup.packs[demo.id]);
  assert.deepEqual(upgraded.state.packs['901'].active.answers, {});
  assert.deepEqual(JSON.parse(fs.readFileSync(upgraded.file)).packIds, [demo.id,'901']);
  const backups = fs.readdirSync(original.dir).filter(name => name.startsWith('progress.json.before-catalog-'));
  assert.equal(backups.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(original.dir,backups[0])), bytes);
  const reopened = new ExpandedStore(original.dir);
  reopened.load();
  assert.equal(reopened.warning, '');
  assert.deepEqual(reopened.state.packs['901'], upgraded.state.packs['901']);
  reopened.switchPack('901');
  reopened.answer('1','C');
  const corrupt = structuredClone(reopened.state);
  delete corrupt.packs['901'];
  assert.throws(() => reopened.importState(corrupt));
  assert.equal(reopened.current().active.answers['1'], 'C');
  reopened.importState(backup);
  assert.equal(reopened.state.selectedPackId, demo.id);
  assert.deepEqual(reopened.current(), backup.packs[demo.id]);
  assert.deepEqual(reopened.state.packs['901'].active.answers, {});
});

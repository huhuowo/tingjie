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

test('per-question clips survive reopen and import, stay on their attempt, and can be removed', t => {
  const store = createStore(t);
  const firstLesson = require('../app/data/catalog.json').find(p => p.id === store.state.selectedPackId);
  const [first, second] = firstLesson.questionIds;
  const firstRange = {start:0, end:1.25};
  const secondRange = {start:2.5, end:8.25};
  assert.throws(() => store.clip(first, firstRange), /先提交/);
  for (const id of firstLesson.questionIds) store.answer(id, 'A');
  store.submit();
  const attemptId = store.current().active.id;
  store.clip(first, firstRange);
  store.clip(second, secondRange);
  store.clip(first, {start:1, end:4});
  const expected = {[first]:{start:1,end:4}, [second]:secondRange};
  const imported = JSON.parse(JSON.stringify(store.state));
  const reopened = new Store(store.dir);
  reopened.load();
  assert.deepEqual(reopened.current().active.clips, expected);
  assert.deepEqual(reopened.current().history[0].clips, expected);
  reopened.clip(first, null);
  assert.deepEqual(reopened.current().active.clips, {[second]:secondRange});
  assert.deepEqual(reopened.current().history[0].clips, {[second]:secondRange});
  reopened.importState(imported);
  reopened.newAttempt();
  assert.deepEqual(reopened.current().active.clips, {});
  assert.throws(() => reopened.clip(first, null), /先提交/);
  for (const id of firstLesson.questionIds) reopened.answer(id, 'B');
  reopened.submit();
  reopened.clip(first, firstRange);
  assert.deepEqual(reopened.current().history.find(a => a.id === attemptId).clips, expected);
  assert.deepEqual(reopened.current().active.clips, {[first]:firstRange});
});

test('invalid clips in edits or backups leave saved answers and history intact', t => {
  const store = createStore(t);
  const {questionIds} = require('../app/data/catalog.json').find(p => p.id === store.state.selectedPackId);
  const [q] = questionIds;
  const range = {start:0, end:2};
  const unsubmitted = structuredClone(store.state);
  unsubmitted.packs[unsubmitted.selectedPackId].active.clips[q] = range;
  assert.throws(() => store.importState(unsubmitted));
  for (const id of questionIds) store.answer(id,'C');
  store.submit();
  const bytes = fs.readFileSync(store.file);
  const invalid = [
    {}, [], {start:-1, end:2}, {start:0, end:3601}, {start:2, end:1},
    {start:1,end:1.3}, {start:NaN,end:3}, {start:0,end:Infinity},
    {start:'0',end:1}, {start:0,end:1,other:3}
  ];
  const forged = (id, clips) => {
    const state = structuredClone(store.state);
    state.packs[state.selectedPackId].active.clips = clips;
    state.packs[state.selectedPackId].history[0].clips = structuredClone(clips);
    assert.throws(() => store.importState(state), id);
  };
  for (const bad of invalid) {
    assert.throws(() => store.clip(q,bad));
    forged('invalid segment', {[q]:bad});
  }
  assert.throws(() => store.clip('unknown',range), /题号/);
  assert.throws(() => store.clip('unknown',null), /题号/);
  forged('unknown question', {unknown:range});
  for (const clips of [null, [], '', 3, new Date()]) forged('invalid clip map', clips);
  const mismatch = structuredClone(store.state);
  mismatch.packs[mismatch.selectedPackId].active.clips[q] = range;
  assert.throws(() => store.importState(mismatch), /不一致/);
  store.locked = true;
  assert.throws(() => store.clip(q,range), /先恢复/);
  assert.throws(() => store.clip(q,null), /先恢复/);
  assert.deepEqual(fs.readFileSync(store.file), bytes);
});

test('legacy attempts without clips load and restore with an empty clip map', t => {
  const store = createStore(t);
  const {questionIds} = require('../app/data/catalog.json').find(p => p.id === store.state.selectedPackId);
  for (const id of questionIds) store.answer(id,'A');
  store.submit();
  const legacy = structuredClone(store.state);
  for (const pack of Object.values(legacy.packs)) {
    delete pack.active.clips;
    for (const attempt of pack.history) delete attempt.clips;
  }
  const original = JSON.stringify(legacy);
  fs.writeFileSync(store.file, original);
  const reopened = new Store(store.dir);
  reopened.load();
  assert.equal(reopened.locked,false);
  assert.deepEqual(reopened.current().active.clips, {});
  assert.deepEqual(reopened.current().history[0].clips, {});
  assert.equal(fs.readFileSync(store.file, 'utf8'), original);
  // Also accept the equivalent empty map in one copy of an old submission.
  legacy.packs[legacy.selectedPackId].active.clips = {};
  reopened.importState(legacy);
  reopened.clip(questionIds[0], {start:0,end:1});
  assert.equal(reopened.current().history[0].clips[questionIds[0]].end, 1);
});

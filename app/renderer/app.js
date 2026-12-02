'use strict';
const $=id=>document.getElementById(id);
let model, pending=0, queue=Promise.resolve(), pointA=null,pointB=null;
let lastPlaybackSave=0,transitioning=false,mediaReady=false;
let confirmMode='new';
const audio=$('audio');
let historyPreviewPosition = null;
const clipPlayer = new ClipPlayer(audio, updateClipControls, error);
const timeline = $('playback-position');
let previewingPosition = false;
const time=t=>Number.isFinite(t)?`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`:'--:--';
function error(e,unsaved=false){unsaved=unsaved||$('save-state').classList.contains('save-failed');$('banner').textContent=e.message||String(e);$('banner').hidden=false;$('save-state').textContent=unsaved?'保存失败，请先保留本次内容':'操作未完成，已有记录保留';$('save-state').className=unsaved?'save-failed':'operation-failed';}
function saved(){if(pending)return;$('save-state').textContent=model?.locked?'记录待恢复':'已保存到本机';$('save-state').className='';}
function save(fn){pending++;$('save-state').textContent='正在保存…';$('save-state').className='saving';
  const task=queue.then(fn).then(s=>{if(!s.warning&&$('banner').textContent===model?.warning)$('banner').hidden=true;model=s;updateAnswered();return s;});
  queue=task.catch(e=>{error(e,true);}).finally(()=>{pending--;if(!$('save-state').classList.contains('save-failed'))saved();});
  return task;
}
function updateAnswered(){if(!model)return;const n=Object.keys(model.state.active.answers).length;$('answered').textContent=`${n} / ${model.pack.questions.length} 已答`;$('answer-progress').max=model.pack.questions.length;$('answer-progress').value=n;$('submit').disabled=n!==model.pack.questions.length||model.locked;$('history-count').textContent=model.history.length;}
function showPage(page){
  if (!model) return;
  if (clipPlayer.active?.key !== 'manual') clipPlayer.stop();
  if (page !== 'history') restoreHistoryPosition();
  for (const name of ['library','practice','history']) {
    const current = page === name;
    $(name + '-view').hidden = !current;
    const button = $('nav-' + name);
    button.classList.toggle('selected', current);
    if (current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('current-view-label').textContent = {practice:'当前练习', library:'课程库', history:'学习记录'}[page];
  if (page !== 'practice') audio.pause();
  if (page === 'history') { renderHistorySummary(); renderHistory(); }
  if (page === 'library') renderLibrary();
  const dock = page === 'history' ? $('history-clip-dock') : $('practice-clip-dock');
  dock.append($('clip-controls'));
  updateClipControls();
  window.scrollTo(0, 0);
}
function switchView(history){showPage(history ? 'history' : 'practice');}
function restoreHistoryPosition(){
  if (historyPreviewPosition === null) return;
  if (mediaReady) audio.currentTime = historyPreviewPosition;
  historyPreviewPosition = null;
}
function element(tag, className, text){
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function clipLabel(clip) {
  const clock = seconds => time(seconds).padStart(5, '0');
  if (Math.floor(clip.start) === Math.floor(clip.end)) {
    const tenth = value => clock(value) + '.' + Math.floor((value % 1) * 10);
    return tenth(clip.start) + '–' + tenth(clip.end);
  }
  return clock(clip.start) + '–' + clock(clip.end);
}
function clipLine(label, clip, qid, type, attemptId = '') {
  const row = element('div','clip-line');
  row.append(element('span','clip-label',label), element('span','clip-time',clipLabel(clip)));
  const button = element('button','clip-play','播放');
  button.type = 'button';
  button.dataset[type] = qid;
  button.dataset.start = String(clip.start);
  button.dataset.end = String(clip.end);
  if (attemptId) button.dataset.attemptId = attemptId;
  button.setAttribute('aria-label',label + '，' + clipLabel(clip) + '，播放');
  button.onclick = () => {
    if (!mediaReady || transitioning || !clipPlayer.valid(clip)) return;
    if (type === 'historyClip' && historyPreviewPosition === null) historyPreviewPosition = audio.currentTime;
    const total = $('clip-repeat').value === 'infinite' ? Infinity : Number($('clip-repeat').value);
    clipPlayer.start(clip,total, '第 ' + qid + ' 题 · ' + (type === 'evidenceClip' ? '教材片段' : '我的片段'),type + ':' + attemptId + ':' + qid);
  };
  row.append(button);
  return row;
}
function fillClipPanel(panel, qid) {
  const active = model.state.active;
  const own = active.clips?.[qid];
  const evidence = model.review?.evidenceClips?.[qid];
  panel.replaceChildren();
  if (evidence && Number.isFinite(evidence.start) && Number.isFinite(evidence.end) && evidence.start >= 0 && evidence.end > evidence.start + 0.3) {
    panel.append(clipLine('教材片段', evidence, qid, 'evidenceClip'));
  }
  const ownRow = own ? clipLine('我的回听片段',own,qid,'playClip') : element('div','clip-line');
  if (!own) ownRow.append(element('span','clip-label','我的回听片段'));
  const store = element('button', 'clip-save', own ? '用 A/B 更新' : '保存 A/B 到本题');
  store.type = 'button';
  store.dataset.saveClip = qid;
  store.title = '在播放器依次设置 A 和 B，然后保存这道题的回听位置';
  const persist = value => act(async () => {
    if (model.locked || transitioning) return;
    if (value && (!mediaReady || !clipPlayer.valid(value))) return;
    if (clipPlayer.active?.key === 'playClip::' + qid) clipPlayer.stop();
    await save(() => window.cet6.clip(qid, value));
    if (panel.isConnected && model.state.active.id === active.id) {
      const hadFocus = panel.contains(document.activeElement);
      fillClipPanel(panel,qid);
      if (!$('history-view').hidden) renderHistory();
      updateClipControls();
      if (hadFocus) panel.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
    }
  });
  store.onclick = () => persist({start:pointA,end:pointB});
  ownRow.append(store);
  if (own) {
    const remove = element('button','clip-delete','删除');
    remove.type = 'button';
    remove.dataset.deleteClip = qid;
    remove.setAttribute('aria-label','删除第 ' + qid + ' 题的回听片段');
    remove.onclick = () => persist(null);
    ownRow.append(remove);
  }
  panel.append(ownRow);
}
function updateClipControls() {
  updateLoop();
  const run = clipPlayer.active?.key === 'manual' ? null : clipPlayer.active;
  const historical = !$('history-view').hidden;
  $('clip-controls').hidden = historical ? !document.querySelector('[data-history-clip]') : !model?.state.active.submittedAt;
  $('clip-stop').hidden = !run;
  $('clip-repeat').disabled = transitioning || !!run;
  const plays = run && (run.total === Infinity ? String(run.pass) : run.pass + '/' + run.total);
  $('clip-status').textContent = run ? run.label + ' · 第 ' + plays + ' 遍' : clipPlayer.message;
  const canSave = mediaReady && !transitioning && !model?.locked && clipPlayer.valid({start:pointA,end:pointB});
  for (const button of document.querySelectorAll('[data-save-clip]')) button.disabled = !canSave;
  for (const button of document.querySelectorAll('[data-delete-clip]')) button.disabled = transitioning || model?.locked;
  for (const button of document.querySelectorAll('.clip-play')) {
    button.disabled = !mediaReady || transitioning || !clipPlayer.valid({start:Number(button.dataset.start),end:Number(button.dataset.end)});
  }
}
function renderHistorySummary(){
  const target = $('history-summary');
  const total = model.history.length;
  target.replaceChildren();
  const best = total ? Math.max(...model.history.map(record => record.score)) + ' / ' + model.pack.questions.length : '—';
  const stats = [['已提交', total + ' 次'], ['本节最高答对', best]];
  for (const [label, value] of stats) {
    const stat = element('div', 'history-stat');
    stat.append(element('small','',label), element('strong','',value));
    target.append(stat);
  }
}
const openPapers = new Map();
function renderLibrary(){
  const papers = new Map();
  let allQuestions = 0;
  let completed = 0;
  for (const pack of model.catalog) {
    const name = pack.group || '听力练习';
    if (!papers.has(name)) {
      const stamp = name.match(/(\d{4})\s*年\s*(\d{1,2})\s*月/);
      papers.set(name, {name, year:stamp?.[1] || '', month:stamp ? String(Number(stamp[2])) : '', lessons:[]});
    }
    papers.get(name).lessons.push(pack);
    allQuestions += pack.questionIds.length;
    if (pack.submitted) completed++;
  }
  $('library-summary').textContent = papers.size + ' 套试卷 · ' + model.catalog.length + ' 节 · ' + allQuestions + ' 道题 · 已练 ' + completed + ' 节';
  const groups = Array.from(papers.values()).sort((a,b) => Number(b.year) - Number(a.year) || Number(b.month) - Number(a.month));
  const year = fillDateFilter('library-year', groups.map(p => p.year), '全部年份', '年');
  const byYear = groups.filter(p => !year || p.year === year);
  const month = fillDateFilter('library-month', byYear.map(p => p.month), '全部月份', '月');
  const visible = byYear.filter(p => !month || p.month === month);
  $('filtered-count').textContent = '共 ' + visible.length + ' 套';
  const target = $('library-groups');
  target.replaceChildren();
  for (const paper of visible) {
    const details = element('details', 'paper-group');
    details.dataset.group = paper.name;
    details.open = openPapers.get(paper.name) ?? paper.lessons.some(p => p.id === model.pack.id);
    details.addEventListener('toggle', () => { if(details.isConnected) openPapers.set(paper.name, details.open); });
    const summary = element('summary');
    const parts = paper.name.split(/\s*[·・]\s*/);
    const edition = parts.length > 1 ? parts[parts.length - 1] : '';
    const mark = element('span', 'paper-symbol', edition.match(/第(.+?)套/)?.[1] || '卷');
    mark.setAttribute('aria-hidden','true');
    const info = element('span', 'paper-info');
    const questions = paper.lessons.reduce((sum,p) => sum + p.questionIds.length,0);
    info.append(element('strong','',paper.name),element('small','',paper.lessons.length + ' 节课程 · ' + questions + ' 道题'));
    const done = paper.lessons.filter(p => p.submitted).length;
    const status = element('span','paper-progress');
    const progress = element('progress');
    progress.setAttribute('aria-label',paper.name + ' 已练课程');
    progress.max = paper.lessons.length;
    progress.value = done;
    status.append(element('small','','已练 ' + done + ' / ' + paper.lessons.length + ' 节'),progress);
    summary.append(mark,info,status);
    const rows = element('div','paper-lessons');
    for (const pack of paper.lessons) {
      const current = model.pack.id === pack.id;
      const button = element('button','lesson-row' + (current ? ' current' : ''));
      button.dataset.packId = pack.id;
      button.disabled = model.locked && !current;
      const title = element('span','lesson-title',pack.section);
      title.append(element('small','',pack.subtitle.split('·').slice(1).join('·').trim() || pack.questionIds.length + ' 道题'));
      const label = current ? '当前课程' : pack.submitted ? '练过' + pack.submitted + '次' : '进入练习';
      button.append(element('span','lesson-id',pack.id),title,element('span','lesson-state',label),element('span','','›'));
      button.onclick = () => {
        if (current) return showPage('practice');
        act(() => changePractice(() => window.cet6.switchPack(pack.id)));
      };
      rows.append(button);
    }
    details.append(summary,rows);
    target.append(details);
  }
}
function fillDateFilter(id, values, allLabel, suffix){
  const select = $(id);
  const previous = select.value;
  select.replaceChildren(new Option(allLabel, ''));
  for (const value of [...new Set(values.filter(Boolean))].sort((a,b) => Number(b)-Number(a))) {
    select.add(new Option(value + suffix, value));
  }
  select.value = values.includes(previous) ? previous : '';
  return select.value;
}
function renderHistory(){
  const list = $('history-list');
  list.replaceChildren();
  if (!model.history.length) {
    list.append(element('div','empty-state','还没有提交记录。完成一次练习，答案与复盘就会留在这里。'));
    return;
  }
  for (const attempt of model.history) {
    const card = element('article','history-card');
    card.append(element('span','history-score',attempt.score + ' / ' + model.pack.questions.length));
    card.append(element('h2','',model.pack.id + ' · ' + model.pack.section));
    card.append(element('time','',new Date(attempt.submittedAt).toLocaleString('zh-CN')));
    const answers = Object.entries(attempt.answers).map(([qid,letter]) => qid + letter);
    card.append(element('div','history-answers','你的作答：' + answers.join(' · ')));
    for (const [qid,note] of Object.entries(attempt.notes)) {
      if (note) card.append(element('p','','第' + qid + '题复盘：' + note));
    }
    for (const [qid,clip] of Object.entries(attempt.clips || {})) {
      const row = clipLine('第 ' + qid + ' 题 · 我的回听片段', clip, qid, 'historyClip', attempt.id);
      card.append(row);
    }
    list.append(card);
  }
}
function renderCatalog(){
  const picker = $('pack-select');
  const groups = new Map();
  let questionCount = 0;
  picker.replaceChildren();
  for (const pack of model.catalog) {
    const groupName = pack.group || '听力练习';
    if (!groups.has(groupName)) {
      const group = document.createElement('optgroup');
      group.label = groupName;
      groups.set(groupName, group);
      picker.append(group);
    }
    const option = document.createElement('option');
    option.value = pack.id;
    option.textContent = pack.id + ' · ' + pack.section + (pack.submitted ? ' · 练过' + pack.submitted + '次' : '');
    groups.get(groupName).append(option);
    questionCount += pack.questionIds.length;
  }
  const index = model.catalog.findIndex(pack => pack.id === model.pack.id);
  const next = model.catalog[index + 1];
  picker.value = model.pack.id;
  picker.disabled = model.locked || transitioning;
  $('pack-group').textContent = model.catalog[index].group || model.pack.title;
  $('catalog-summary').textContent = '共 ' + model.catalog.length + ' 节 · ' + questionCount + ' 道题';
  $('pack-number').textContent = String(index + 1).padStart(2,'0') + ' / ' + String(model.catalog.length).padStart(2,'0');
  $('next-pack').hidden = !model.state.active.submittedAt || !next;
  if (next) {
    $('next-pack').dataset.packId = next.id;
    $('next-pack').textContent = '下一节 · ' + next.id + ' ' + next.section + ' →';
    $('next-pack').title = (next.group || '') + ' ' + next.subtitle;
  } else {
    delete $('next-pack').dataset.packId;
  }
}
function render(){
  const active=model.state.active;const submitted=!!active.submittedAt;
  renderCatalog();
  $('pack-tag').textContent=model.pack.id;$('pack-eyebrow').textContent='六级听力 / 练习 '+model.pack.id;
  $('player-title').textContent = model.pack.section;
  $('instruction').textContent=model.pack.instruction;$('question-count').textContent=model.pack.questions.length+' 道题';
  audio.setAttribute('aria-label',model.pack.id+' '+model.pack.section+'听力音频');
  $('pack-title').textContent=model.pack.title;$('pack-subtitle').textContent=model.pack.subtitle;$('version').textContent='v'+model.version;
  $('history-context').textContent = model.pack.title + ' · ' + model.pack.id + ' ' + model.pack.section;
  $('phase').textContent=submitted?'核对与复盘':'听与作答';$('question-title').textContent=submitted?'本节复盘':'第 ' + model.pack.questions[0].id + '—' + model.pack.questions.at(-1).id + ' 题';
  $('submit').hidden=submitted;$('submit-note').hidden=submitted;$('after-submit').hidden=!submitted;
  $('transcript').hidden = !submitted || !model.pack.sourceUrl;
  $('review-source').textContent = submitted ? (model.review.source || '') : '';
  const transcript = submitted ? model.review.transcript : '';
  $('offline-transcript').hidden = !transcript;
  $('offline-transcript').open = false;
  $('transcript-text').textContent = transcript || '';
  $('recover').hidden=!model.locked;
  $('banner').hidden=!model.warning;if(model.warning)$('banner').textContent=model.warning;
  $('result').hidden=!submitted;
  if(submitted){const score=model.history.find(a=>a.id===active.id)?.score;$('result').replaceChildren();const number=document.createElement('strong');number.textContent=`${score} / ${model.pack.questions.length}`;$('result').append(number,document.createTextNode('题答对'));const tip=document.createElement('p');tip.textContent='重听拿不准的句子，在题目下记下时间点和判断依据。';$('result').append(tip);}
  const target=$('questions');target.replaceChildren();
  for(const q of model.pack.questions){const field=document.createElement('fieldset');field.className='question';const legend=document.createElement('legend');legend.textContent=q.prompt ? 'Question ' + q.id + ' · ' + q.prompt : 'Question ' + q.id;if(submitted)legend.append(document.createTextNode(active.answers[q.id] === model.review.answers[q.id] ? ' · 已答对' : ' · 答错'));field.append(legend);const opts=document.createElement('div');opts.className='options';
    for(const [letter,text]of Object.entries(q.options)){const label=document.createElement('label');label.className='option';if(submitted&&model.review.answers[q.id]===letter)label.classList.add('correct');if(submitted&&active.answers[q.id]===letter&&model.review.answers[q.id]!==letter)label.classList.add('wrong');
      const input=document.createElement('input');input.type='radio';input.name='q'+q.id;input.value=letter;input.checked=active.answers[q.id]===letter;input.disabled=submitted||model.locked;
      input.addEventListener('change',()=>{save(()=>window.cet6.answer(q.id,letter)).catch(()=>{});});
      const mark=document.createElement('span');mark.className='letter';mark.textContent=letter;const content=document.createElement('span');content.textContent=text;label.append(input,mark,content);opts.append(label);}
    field.append(opts);
    if(submitted){const review=document.createElement('p');review.className='review-note';review.textContent=`正确答案 ${model.review.answers[q.id]} · ${model.review.notes[q.id]}`;field.append(review);const label=document.createElement('label');label.className='note-label';label.textContent='我的复盘 · 哪一处没听明白？';const note=document.createElement('textarea');note.id='note-'+q.id;note.maxLength=4000;note.placeholder='例如：01:24，认识单词，但连读时没有听出来。';note.value=active.notes[q.id]||'';note.addEventListener('input',()=>{const value=note.value;save(()=>window.cet6.note(q.id,value)).catch(()=>{});});label.append(note);field.append(label);}
    if (submitted) {
      const panel = element('div','question-clips');
      panel.dataset.questionClips = q.id;
      fillClipPanel(panel, q.id);
      field.append(panel);
    }
    target.append(field);
  }
  updateAnswered();updateClipControls();saved();
}
async function flush(){await queue;if($('save-state').classList.contains('save-failed'))throw new Error('还有内容未保存，请保留本次笔记并处理保存问题后再切换。');}
function setMediaReady(ready){
  mediaReady = ready;
  previewingPosition = false;
  timeline.max = ready ? Math.ceil(audio.duration) : 0;
  timeline.disabled = !ready || transitioning;
  showPosition(ready ? audio.currentTime : 0);
  for (const id of ['toggle-play','seek-back','seek-forward','mark-a','mark-b']) $(id).disabled = !ready;
  updateClipControls();
}
function loadAudio(){
  setMediaReady(false);
  lastPlaybackSave = Date.now();
  $('audio-error').hidden = true;
  $('duration').textContent = model.pack.duration || '正在读取音频';
  audio.defaultPlaybackRate = Number($('speed').value);
  audio.src = model.audioUrl;
  audio.playbackRate = audio.defaultPlaybackRate;
}
// Pause and finish all saves in the OLD pack before changing the selected pack.
function setTransitioning(busy){
  transitioning = busy;
  timeline.disabled = busy || !mediaReady;
  $('pack-select').disabled = busy || model.locked;
  $('question-form').inert = busy;
  $('after-submit').inert = busy;
  updateClipControls();
}
async function changePractice(fn){
  if(transitioning)return;
  setTransitioning(true);
  try{
    clipPlayer.stop();audio.pause();restoreHistoryPosition();await flush();
    if(model&&!model.locked&&mediaReady){const position=audio.currentTime;await save(()=>window.cet6.playback(position));}
    const next=await fn();
    if(next){model=next;pointA=null;pointB=null;confirmMode='new';updateLoop();render();loadAudio();switchView(false);window.scrollTo(0,0);}
  }finally{setTransitioning(false);$('pack-select').value=model.pack.id;}
}
$('pack-select').onchange=()=>{const id=$('pack-select').value;act(()=>changePractice(()=>window.cet6.switchPack(id)));};
$('next-pack').onclick = () => {
  const id = $('next-pack').dataset.packId;
  if (id) act(() => changePractice(() => window.cet6.switchPack(id)));
};
async function act(fn){try{return await fn();}catch(e){error(e);}}
$('question-form').addEventListener('submit', event => {
  event.preventDefault();
  if (transitioning) return;
  act(async () => {
    setTransitioning(true);
    try {
      await flush();
      model = await window.cet6.submit();
      render();
      $('result').scrollIntoView({behavior:'smooth', block:'center'});
    } finally {
      setTransitioning(false);
    }
  });
});
$('nav-practice').onclick=()=>switchView(false);$('back-practice').onclick=()=>switchView(false);$('nav-history').onclick=()=>switchView(true);
$('nav-library').onclick = () => showPage('library');
$('browse-packs').onclick = () => showPage('library');
$('resume-practice').onclick = () => showPage('practice');
$('library-year').onchange = renderLibrary;
$('library-month').onchange = renderLibrary;
function confirmAction(mode){confirmMode=mode;const d=$('confirm-new');d.querySelector('h2').textContent=mode==='recover'?'保留损坏文件并重新开始？':'开始新一轮练习？';d.querySelector('p').textContent=mode==='recover'?'旧文件不会删除，你仍可稍后导入有效备份。':'已提交的答案和复盘会留在学习记录中。';d.showModal();}
$('new-attempt').onclick=()=>confirmAction('new');$('cancel-new').onclick=()=>{$('confirm-new').close();confirmMode='new';};
$('confirm-new-button').onclick=()=>act(()=>changePractice(async()=>{const s=await(confirmMode==='recover'?window.cet6.recover():window.cet6.newAttempt());$('confirm-new').close();window.scrollTo(0,0);return s;}));
$('export').onclick=()=>act(async()=>{await flush();const r=await window.cet6.export();if(!r.canceled){$('save-state').textContent='备份已导出';}});
$('import').onclick=()=>act(()=>changePractice(async()=>{const r=await window.cet6.import();return r.canceled?null:r.snapshot;}));
$('recover').onclick=()=>confirmAction('recover');
$('transcript').onclick=()=>act(()=>window.cet6.openTranscript());$('data-directory').onclick=()=>act(()=>window.cet6.openData());
$('speed').onchange=()=>{audio.defaultPlaybackRate=Number($('speed').value);audio.playbackRate=audio.defaultPlaybackRate;};
$('volume').oninput = () => { audio.volume = Number($('volume').value) / 100; };
$('toggle-play').onclick = () => act(async () => {
  if (audio.paused) await audio.play();
  else audio.pause();
});
function updatePlayControl(){
  const button = $('toggle-play');
  const playing = !audio.paused && !audio.ended;
  button.classList.toggle('is-playing',playing);
  const label = playing ? '暂停音频' : '播放音频';
  button.setAttribute('aria-label',label);
  button.title = label;
}
for (const event of ['play','pause','ended','emptied']) audio.addEventListener(event,updatePlayControl);
function skipAudio(seconds){
  if (!mediaReady || transitioning) return;
  const manual = clipPlayer.active?.key === 'manual';
  if (clipPlayer.active && !manual) clipPlayer.stop();
  const start = manual ? pointA : 0;
  const end = manual ? pointB : audio.duration;
  audio.currentTime = Math.max(start, Math.min(end, audio.currentTime + seconds));
}
$('seek-back').onclick = () => skipAudio(-5);
$('seek-forward').onclick = () => skipAudio(5);
function showPosition(seconds, updateThumb = true){
  const elapsed = time(seconds);
  const total = mediaReady ? time(audio.duration) : '--:--';
  if (updateThumb) timeline.value = mediaReady && seconds >= audio.duration ? timeline.max : Math.floor(seconds);
  timeline.setAttribute('aria-valuetext', elapsed + ' / ' + total);
  $('position-time').textContent = elapsed + ' / ' + total;
}
timeline.addEventListener('input', () => {
  if (clipPlayer.active && clipPlayer.active.key !== 'manual') clipPlayer.stop();
  previewingPosition = true;
  showPosition(Math.min(timeline.valueAsNumber, audio.duration), false);
});
timeline.addEventListener('change', () => {
  previewingPosition = false;
  if (!mediaReady || transitioning) return;
  const target = Math.min(timeline.valueAsNumber, audio.duration);
  if (clipPlayer.active?.key === 'manual') {
    if (target < pointA || target >= pointB) clipPlayer.release();
  } else if (clipPlayer.active) clipPlayer.stop();
  audio.currentTime = target;
  showPosition(target);
});
function cancelPreview(){
  if (!previewingPosition) return;
  previewingPosition = false;
  showPosition(mediaReady ? audio.currentTime : 0);
}
timeline.addEventListener('pointercancel', cancelPreview);
timeline.addEventListener('pointerup', () => requestAnimationFrame(cancelPreview));
timeline.addEventListener('blur', cancelPreview);
function updateLoop(){
  const manual = clipPlayer.active?.key === 'manual';
  $('loop').disabled = !mediaReady || transitioning || !clipPlayer.valid({start:pointA,end:pointB});
  $('loop').textContent = manual ? '停止循环' : '开启循环';
  $('loop').classList.toggle('enabled', manual);
  $('loop-status').textContent = pointA === null ? '卡住的句子，可以设 A、B 两点反复听。' :
    'A ' + time(pointA) + ' → B ' + (pointB === null ? '待设置' : time(pointB)) + (manual ? ' · 循环中' : '');
}
$('mark-a').onclick = () => {
  const position = audio.currentTime;
  if (clipPlayer.active?.key === 'manual') clipPlayer.release();
  else clipPlayer.stop();
  pointA = position;
  pointB = null;
  updateClipControls();
};
$('mark-b').onclick = () => {
  const position = audio.currentTime;
  if (!clipPlayer.valid({start:pointA,end:position})) {
    $('loop-status').textContent = '先设起点 A，再把音频移动到更后的终点 B。';
    return;
  }
  pointB = position;
  if (clipPlayer.active?.key === 'manual') {
    clipPlayer.active.end = position;
    clipPlayer.scheduleBoundary();
  } else clipPlayer.stop();
  updateClipControls();
};
$('loop').onclick = () => {
  if (clipPlayer.active?.key === 'manual') clipPlayer.release();
  else clipPlayer.start({start:pointA,end:pointB}, Infinity, 'A/B 循环', 'manual');
};
$('clip-stop').onclick = () => clipPlayer.stop('已停止回听');
audio.addEventListener('loadedmetadata',()=>{$('audio-error').hidden=true;$('duration').textContent='全长 '+time(audio.duration);if(model && Number.isFinite(audio.duration)){audio.currentTime=Math.min(model.state.active.playback,audio.duration);setMediaReady(true);}});
audio.addEventListener('error',()=>{clipPlayer.stop();setMediaReady(false);pointA=null;pointB=null;updateLoop();$('audio-error').hidden=false;});
audio.addEventListener('timeupdate',()=>{if(mediaReady&&!previewingPosition)showPosition(audio.currentTime);if(historyPreviewPosition===null&&model&&!model.locked&&!transitioning&&mediaReady&&Date.now()-lastPlaybackSave>5000){lastPlaybackSave=Date.now();const t=audio.currentTime;save(()=>window.cet6.playback(t)).catch(()=>{});}});
audio.addEventListener('pause',()=>{if(historyPreviewPosition===null&&model&&!model.locked&&!transitioning&&mediaReady){const t=audio.currentTime;save(()=>window.cet6.playback(t)).catch(()=>{});}});
audio.addEventListener('seeked', () => {
  if (historyPreviewPosition !== null || !model || model.locked || transitioning || !mediaReady || !audio.paused) return;
  const position = audio.currentTime;
  if (Math.abs(position - model.state.active.playback) > 0.05) {
    save(() => window.cet6.playback(position)).catch(() => {});
  }
});
// An immediate radio/note change reaches the main process before a normal close;
// warn rather than hide an outstanding/failed save.
window.addEventListener('beforeunload',e=>{if(pending||$('save-state').classList.contains('save-failed')){e.preventDefault();e.returnValue='还有记录未保存完成';}});
act(async()=>{model=await window.cet6.load();render();loadAudio();});

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const MAX_BYTES=16*1024*1024;
const MAX_PLAYBACK_SECONDS = 3600;
const catalog=require('./data/catalog.json');
const packIds=catalog.map(p=>p.id);
const edition = 'tingjie-public';
const questionKeys=id=>catalog.find(p=>p.id===id)?.questionIds;
function freshAttempt() {
  return {id: crypto.randomUUID(), startedAt: new Date().toISOString(), submittedAt: null, answers: {}, notes: {}, clips: {}, playback: 0};
}
function freshState() {
  return {schemaVersion:1,edition,packIds:[...packIds],selectedPackId:packIds[0],packs:Object.fromEntries(packIds.map(id=>[id,{active:freshAttempt(),history:[]}])),updatedAt:new Date().toISOString()};
}
function isRecord(value) {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function validClipRange(range) {
  return isRecord(range) && Object.keys(range).length === 2 &&
    Object.hasOwn(range, 'start') && Object.hasOwn(range, 'end') &&
    Number.isFinite(range.start) && Number.isFinite(range.end) &&
    range.start >= 0 && range.end > range.start + 0.3 && range.end <= MAX_PLAYBACK_SECONDS;
}
function validAttempt(a,keys) {
  if (!a || typeof a.id !== 'string' || !a.id.length || a.id.length > 100 || typeof a.startedAt !== 'string' || !Number.isFinite(Date.parse(a.startedAt))) return false;
  if (a.submittedAt !== null && (typeof a.submittedAt !== 'string' || !Number.isFinite(Date.parse(a.submittedAt)))) return false;
  if (!a.answers || typeof a.answers !== 'object' || Array.isArray(a.answers) || !a.notes || typeof a.notes !== 'object' || Array.isArray(a.notes)) return false;
  if (!Object.entries(a.answers).every(([k,v]) => keys.includes(k) && typeof v === 'string' && /^[ABCD]$/.test(v))) return false;
  if (!Object.entries(a.notes).every(([k,v]) => keys.includes(k) && typeof v === 'string' && v.length <= 4000)) return false;
  if (Object.hasOwn(a, 'clips')) {
    if (!isRecord(a.clips)) return false;
    for (const [question, range] of Object.entries(a.clips)) {
      if (!a.submittedAt || !keys.includes(question) || !validClipRange(range)) return false;
    }
  }
  if (a.submittedAt && !keys.every(k => a.answers[k])) return false;
  return Number.isFinite(a.playback) && a.playback >= 0 && a.playback <= MAX_PLAYBACK_SECONDS;
}
function validatePack(s,id) {
  const keys=questionKeys(id);
  if (!s || !validAttempt(s.active,keys) || !Array.isArray(s.history) || s.history.length > 5000) throw new Error('不是支持的练习记录，或内容已损坏。原记录未被覆盖。');
  if (!s.history.every(a => validAttempt(a,keys) && a.submittedAt)) throw new Error('历史记录格式不正确。原记录未被覆盖。');
  const ids = new Set(s.history.map(a => a.id));
  if (ids.size !== s.history.length) throw new Error('历史记录编号重复。');
  const activeCopy = s.history.find(a => a.id === s.active.id);
  // Older exports omit clips. Compare empty and omitted maps the same way while
  // keeping the full consistency check for this submission's two copies.
  const withClips = a => Object.hasOwn(a, 'clips') ? a : {...a, clips:{}};
  if (s.active.submittedAt && (!activeCopy || !isDeepStrictEqual(withClips(activeCopy),withClips(s.active)))) throw new Error('本次练习与历史副本不一致。');
  if (!s.active.submittedAt && activeCopy) throw new Error('未提交练习不应出现在历史记录中。');
  // Reconstruct known fields rather than trusting arbitrary imported properties.
  const copy = a => ({id:a.id, startedAt:a.startedAt, submittedAt:a.submittedAt, answers:{...a.answers}, notes:{...a.notes}, clips:structuredClone(a.clips ?? {}), playback:a.playback});
  return {active:copy(s.active),history:s.history.map(copy)};
}
function validateState(input) {
  const savedIds = input?.schemaVersion === 1 && input.edition === edition ? input.packIds : null;
  const savedPacks = input?.packs;
  if (!Array.isArray(savedIds) || !savedPacks || typeof savedPacks !== 'object' || Array.isArray(savedPacks) ||
      !savedIds.includes(input.selectedPackId) || new Set(savedIds).size !== savedIds.length ||
      Object.keys(savedPacks).length !== savedIds.length ||
      !savedIds.every(id => packIds.includes(id) && Object.hasOwn(savedPacks,id))) {
    throw new Error('不支持此版本的学习记录，或练习目录与记录内容不一致。原记录未被覆盖。');
  }
  // A saved ID without its attempt is corruption; a new catalog ID has no saved attempt yet.
  const packs = Object.fromEntries(packIds.map(id => [id, Object.hasOwn(savedPacks, id)
    ? validatePack(savedPacks[id], id) : {active:freshAttempt(), history:[]}]));

  const ids=new Set();
  for(const p of Object.values(packs)){
    for(const a of [...p.history,...(p.active.submittedAt?[]:[p.active])]){
      if(ids.has(a.id))throw new Error('不同练习的记录编号重复。');ids.add(a.id);
    }
  }
  return {schemaVersion:1,edition,packIds:[...packIds],selectedPackId:input.selectedPackId,packs,updatedAt:new Date().toISOString()};
}
class Store {
  constructor(dir) { this.dir=dir; this.file=path.join(dir,'progress.json'); this.warning=''; this.locked=false; this.state=null; }
  parse(file) {
    if (fs.statSync(file).size > MAX_BYTES) throw new Error('记录文件过大。');
    return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  }
  read(file) {return validateState(this.parse(file));}
  current(state=this.state) {return state.packs[state.selectedPackId];}
  load() {
    fs.mkdirSync(this.dir,{recursive:true});
    if (!fs.existsSync(this.file) && !fs.existsSync(this.file+'.bak')) { this.state=freshState(); return this.state; }
    let expanded = false;
    try {
      const saved = this.parse(this.file);
      this.state = validateState(saved);
      expanded = saved.packIds.length < packIds.length;
    }
    catch (e) {
      // Preserve the original bytes before considering recovery. Do not silently replace.
      let preserveProblem=false;
      if (fs.existsSync(this.file)) {try{fs.copyFileSync(this.file,this.file+'.damaged-'+Date.now());}catch{preserveProblem=true;}}
      try { this.state=this.read(this.file+'.bak'); this.locked=preserveProblem; this.warning=preserveProblem?'无法读取或另存主记录，已停止写入；请检查记录目录权限，原文件未删除。':'主记录不可读，已保留损坏原件；当前显示上一次备份。请先导出备份，再继续练习。'; }
      catch { this.state=freshState(); this.locked=true; this.warning=preserveProblem?'记录路径或权限异常，未修改旧文件。请打开记录文件夹检查，或导入有效备份。':'记录不可读，原文件已保留。请导入有效备份，或明确选择“保留旧文件并重新开始”。'; }
    }
    if (expanded) {
      try {
        fs.copyFileSync(this.file, this.file+'.before-catalog-'+crypto.randomUUID(), fs.constants.COPYFILE_EXCL);
        this.write(this.state);
        this.warning = '已保留原记录并添加新课程。';
      } catch {
        this.locked = true;
        this.warning = '原记录可读。扩充课程时备份或保存失败，请检查目录权限。';
      }
    }
    return this.state;
  }
  write(next) {
    const valid=validateState(next);
    const serialized=JSON.stringify(valid,null,2);
    if(Buffer.byteLength(serialized,'utf8')>MAX_BYTES)throw new Error('记录达到容量限制，本次修改未保存。请先导出备份并检查学习记录文件大小。');
    const temp=this.file+'.tmp-'+crypto.randomUUID();
    let fd;
    try {
      fd=fs.openSync(temp,'wx'); fs.writeFileSync(fd,serialized,'utf8'); fs.fsyncSync(fd); fs.closeSync(fd); fd=undefined;
      // Keep the last valid version; a corrupt current file must not poison .bak.
      if (fs.existsSync(this.file)) { try { this.read(this.file); fs.copyFileSync(this.file,this.file+'.bak'); } catch(e) { if(e.code && e.code!=='ENOENT') throw e; } }
      fs.renameSync(temp,this.file);
      this.state=valid; this.locked=false; this.warning='';
      return this.state;
    } finally { if(fd!==undefined) fs.closeSync(fd); if(fs.existsSync(temp)) fs.unlinkSync(temp); }
  }
  change(mutator) {
    if(this.locked) throw new Error('旧记录需要先恢复或明确重新开始，尚未保存新内容。');
    const next=structuredClone(this.state); mutator(next); return this.write(next);
  }
  answer(question, answer) {
    if(!questionKeys(this.state.selectedPackId).includes(question) || typeof answer!=='string' || !/^[ABCD]$/.test(answer)) throw new Error('答案无效。');
    return this.change(state => {const s=this.current(state);if(s.active.submittedAt) throw new Error('已提交的答案不能修改，请开始新一轮。'); s.active.answers[question]=answer; });
  }
  note(question,note) {
    if(!questionKeys(this.state.selectedPackId).includes(question) || typeof note!=='string' || note.length>4000) throw new Error('笔记过长或题号无效。');
    return this.change(state => {const s=this.current(state);s.active.notes[question]=note; const h=s.history.find(a=>a.id===s.active.id); if(h) h.notes[question]=note; });
  }
  clip(question, range) {
    return this.change(state => {
      const {active, history} = this.current(state);
      if (!active.submittedAt) throw new Error('请先提交本次作答，再保存题目片段。');
      if (!questionKeys(state.selectedPackId).includes(question)) throw new Error('片段题号无效。');
      if (range === null) {
        delete active.clips[question];
      } else {
        if (!validClipRange(range)) throw new Error('片段起止时间无效。');
        active.clips[question] = {start:range.start, end:range.end};
      }
      const submission = history.find(attempt => attempt.id === active.id);
      submission.clips = structuredClone(active.clips);
    });
  }
  playback(seconds) {
    if(!Number.isFinite(seconds)||seconds<0||seconds>MAX_PLAYBACK_SECONDS) throw new Error('播放位置无效。');
    if(!this.locked&&this.current().active.playback===seconds)return this.state;
    return this.change(state=>{const s=this.current(state);s.active.playback=seconds;const h=s.history.find(a=>a.id===s.active.id);if(h)h.playback=seconds;});
  }
  submit() {
    return this.change(state=>{
      const s=this.current(state),keys=questionKeys(state.selectedPackId);
      if(s.active.submittedAt) return;
      if(!keys.every(k=>s.active.answers[k])) throw new Error(`请先完成本包${keys.length}道题，再提交。`);
      if(s.history.length>=5000) throw new Error('记录已达容量，请先导出备份。');
      s.active.submittedAt=new Date().toISOString(); s.history.unshift(structuredClone(s.active));
    });
  }
  newAttempt() {return this.change(s=>{this.current(s).active=freshAttempt();});}
  switchPack(id) {if(!packIds.includes(id))throw new Error('练习编号无效。');return this.change(s=>{s.selectedPackId=id;});}
  importState(input) {
    const next=validateState(input);
    // An explicit import keeps a separate copy even if automatic .bak is later updated.
    if(fs.existsSync(this.file)) fs.copyFileSync(this.file,this.file+'.before-import-'+crypto.randomUUID(),fs.constants.COPYFILE_EXCL);
    this.write(next); this.warning='已导入记录；导入前的文件也已保留。'; return this.state;
  }
  recover() { if(!this.locked)throw new Error('当前记录可用，无需重置；请使用“再练一次”保留历史。');this.write(freshState()); this.warning='已重新开始，原损坏文件保留在数据目录中。'; return this.state; }
}
function assertExternalBackupTarget(target,dataDirectory) {
  // Resolve existing parents and existing file links, then compare case-insensitively on Windows.
  let data=fs.realpathSync(dataDirectory);
  let candidate=fs.existsSync(target)?fs.realpathSync(target):path.join(fs.realpathSync(path.dirname(target)),path.basename(target));
  if(process.platform==='win32'){data=data.toLowerCase();candidate=candidate.toLowerCase();}
  const relative=path.relative(data,candidate);
  if(relative==='' || (!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))throw new Error('请选择学习记录文件夹之外的位置，避免覆盖恢复副本。');
}
module.exports={Store,freshState,validateState,MAX_BYTES,assertExternalBackupTarget};

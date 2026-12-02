'use strict';
const {app,BrowserWindow,ipcMain,dialog,shell,Menu,session}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {Store,validateState,MAX_BYTES,assertExternalBackupTarget}=require('./store.cjs');
const catalog=require('./data/catalog.json');
const packs=Object.fromEntries(catalog.map(p=>[p.id,require('./data/'+p.id+'.json')]));
const reviews=Object.fromEntries(catalog.map(p=>[p.id,require('./data/'+p.id+'-review.json')]));
app.setName('听阶 · 六级听力');
// Use a dedicated profile for this edition and a temporary one during tests.
const profile=process.env.CET6_TEST_DATA ? path.resolve(process.env.CET6_TEST_DATA) : path.join(app.getPath('appData'),'听阶-公开版');
app.setPath('userData',profile);
const index=path.join(__dirname,'renderer','index.html');
const pageURL=pathToFileURL(index).href;
let win,store;
function snapshot() {
  const id=store.state.selectedPackId,pack=packs[id],review=reviews[id],state=store.current();
  return {pack,state,selectedPackId:id,catalog:catalog.map(p=>({...p,group:p.group || packs[p.id].title,submitted:store.state.packs[p.id].history.length})),review:state.active.submittedAt?review:null,
    history:state.history.map(a=>({...a,score:pack.questions.filter(q=>a.answers[q.id]===review.answers[q.id]).length})), warning:store.warning, locked:store.locked,
    audioUrl:pathToFileURL(path.join(__dirname,'media',id+'.mp3')).href, version:app.getVersion()};
}
function handle(name,fn) {
  ipcMain.handle('cet6:'+name,async(event,...args)=>{
    try {
      if(event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame || event.senderFrame.url!==pageURL) throw new Error('无效请求来源。');
      return {ok:true,value:await fn(...args)};
    } catch(e) {return {ok:false,error:e.message};}
  });
}
if(!app.requestSingleInstanceLock()) app.quit();
else {
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.show();win.focus();}});
 app.whenReady().then(()=>{
  store=new Store(app.getPath('userData')); store.load();
  Menu.setApplicationMenu(null);
  // Practice works offline; the one explicit transcript button opens the system browser.
  session.defaultSession.webRequest.onBeforeRequest((details,cb)=>cb({cancel:/^https?:/i.test(details.url)}));
  win=new BrowserWindow({width:1280,height:900,minWidth:960,minHeight:680,show:false,backgroundColor:'#f7f7f1',title:'听阶 · 六级听力',icon:path.join(__dirname,'assets','tingjie.png'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(e,url)=>{if(url!==pageURL)e.preventDefault();});
  win.webContents.on('will-prevent-unload',event=>{
    const choice=dialog.showMessageBoxSync(win,{type:'warning',buttons:['留在这里','仍然关闭'],defaultId:0,cancelId:0,message:'还有记录未保存完成',detail:'可先等待保存；若保存失败，请先复制本次笔记。直接关闭可能丢失未保存内容。'});
    if(choice===1)event.preventDefault();
  });
  win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  handle('load',()=>snapshot());
  for(const [name,method] of Object.entries({answer:'answer',note:'note',clip:'clip',playback:'playback',submit:'submit',new:'newAttempt',recover:'recover',switch:'switchPack'}))
    handle(name,(...args)=>{store[method](...args);return snapshot();});
  handle('export',async()=>{
    if(store.locked)throw new Error('记录尚未恢复，请先导入有效备份或重新开始。');
    const r=await dialog.showSaveDialog(win,{title:'备份学习记录',defaultPath:'听阶-学习记录-'+new Date().toISOString().slice(0,10)+'.json',filters:[{name:'学习记录',extensions:['json']}]});
    if(r.canceled||!r.filePath)return {canceled:true};
    assertExternalBackupTarget(r.filePath,store.dir);
    fs.writeFileSync(r.filePath,JSON.stringify(store.state,null,2),'utf8');return {canceled:false};
  });
  handle('import',async()=>{
    const r=await dialog.showOpenDialog(win,{title:'恢复学习记录',properties:['openFile'],filters:[{name:'学习记录',extensions:['json']}]});
    if(r.canceled)return {canceled:true};
    const file=r.filePaths[0];
    if(fs.statSync(file).size>MAX_BYTES)throw new Error('备份过大，未导入。');
    const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
    // Validate before asking to replace; an invalid backup never changes the active state.
    validateState(data);
    const count = data.packIds.length;
    const extra = catalog.length - count;
    let detail = '备份包含 ' + count + ' 节练习。当前记录将另存副本。';
    if (extra) detail += '其余 ' + extra + ' 节将从空白开始。';
    const confirm=await dialog.showMessageBox(win,{type:'question',buttons:['取消','恢复这份备份'],defaultId:0,cancelId:0,message:'用所选备份恢复全部练习记录？',detail});
    if(confirm.response!==1)return {canceled:true};
    store.importState(data);return {canceled:false,snapshot:snapshot()};
  });
  handle('transcript',()=>{
    const url=packs[store.state.selectedPackId].sourceUrl;
    if(!url || !/^https?:\/\//i.test(url)) throw new Error('这节练习没有外部材料链接。');
    return shell.openExternal(url);
  });
  handle('data-directory',()=>shell.openPath(app.getPath('userData')));
  win.loadFile(index);
  win.once('ready-to-show',()=>{if(!process.env.CET6_TEST_HIDDEN)win.show();});
 }).catch(e=>{dialog.showErrorBox('听阶暂时无法打开',e.message);app.exit(1);});
 app.on('window-all-closed',()=>app.quit());
}

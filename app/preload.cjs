'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const call=(name,...args)=>ipcRenderer.invoke('cet6:'+name,...args).then(r=>{if(!r.ok)throw new Error(r.error);return r.value;});
contextBridge.exposeInMainWorld('cet6',Object.freeze({
  load:()=>call('load'), answer:(q,a)=>call('answer',q,a), note:(q,n)=>call('note',q,n),
  clip:(question,range)=>call('clip',question,range),
  playback:t=>call('playback',t), submit:()=>call('submit'), newAttempt:()=>call('new'),switchPack:id=>call('switch',id),
  export:()=>call('export'), import:()=>call('import'), recover:()=>call('recover'),
  openTranscript:()=>call('transcript'), openData:()=>call('data-directory')
}));

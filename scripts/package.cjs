'use strict';
const path=require('node:path');
(async()=>{
 const {packager}=await import('@electron/packager');
 const root=path.resolve(__dirname,'..');
 const output=await packager({dir:path.join(root,'app'),out:path.join(root,'release'),name:'Tingjie-'+require('../app/package.json').version,executableName:'听阶',icon:path.join(root,'app','assets','tingjie.ico'),appVersion:require('../app/package.json').version,platform:'win32',arch:'x64',electronVersion:'45.3.2',overwrite:false,asar:false,prune:true,win32metadata:{CompanyName:'听阶项目贡献者',FileDescription:'听阶 · 六级听力',ProductName:'听阶 · 六级听力'}});
 console.log(JSON.stringify(output));
})().catch(e=>{console.error(e);process.exitCode=1;});

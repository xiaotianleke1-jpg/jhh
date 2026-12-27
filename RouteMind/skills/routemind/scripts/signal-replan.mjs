// Regenerate a preview offline from a local inspection. Never accept edited routes.
import {readFileSync,readdirSync} from 'node:fs';
import {join,extname} from 'node:path';
import {isDeepStrictEqual as eq} from 'node:util';
import {project,write} from './agent-host.mjs';
import {wireOptions} from './wire-signals.mjs';
import {treePage} from './tree-route.mjs';
const read=f=>JSON.parse(readFileSync(f,'utf8'));
try{
 const [root,file,out]=process.argv.slice(2);
 if(process.argv.length!==5||extname(out)!=='.html')throw Error('用法：node signal-replan.mjs 检查目录 wire-zones.json 新预览.html');
 const dir=join(root,'source'),report=read(join(root,'report.json')),spec=read(file);
 const {src,b,schematic,unchanged}=project(dir);
 if(!schematic||report.source!==b.digest||!report.pages?.some(p=>p.file==='signals.html')||
    !Array.isArray(spec.zones)||!eq(spec,{action:'preview-signals',sha256:b.digest,schematicHash:schematic.digest,zones:spec.zones,
     ...(spec.minimums!==undefined?{minimums:spec.minimums}:{})}))
  throw Error('请使用同一次检查的原理图、PCB 和避让框请求');
 const data=Object.fromEntries(readdirSync(dir).filter(f=>/^host-\w+\.json$/.test(f)).map(f=>[f.slice(5,-5),read(join(dir,f))]));
 const options=wireOptions(src,data,schematic,undefined,spec.zones,spec.minimums);
 unchanged();
 write(out,treePage(options));
 console.log('已生成 '+options.plans.length+' 个方案，请打开 '+out+' 核对后导出布线请求。');
}catch(e){console.error(e.message);process.exitCode=1}

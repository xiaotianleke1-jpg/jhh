// Re-verify two or three trials from their saved native evidence before comparing.
import {join,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import {project} from './agent-host.mjs';
import {seriesOptions,seriesPlan,seriesPage,verifySeries} from './series-bank.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const json=f=>JSON.parse(readFileSync(f,'utf8'));

export function compareSeries(dirs){
 check(dirs.length>=2&&dirs.length<=3,'请提供两次或三次布局布线试验的结果目录');
 let options;
 const results=[];
 for(const dir of dirs){
  function read(tag){
   const folder=join(dir,tag),data={};
   for(const f of readdirSync(folder))if(/^host-\w+\.json$/.test(f))data[f.slice(5,-5)]=json(join(folder,f));
   return {...project(folder),data};
  }
  const original=read('source'),mid=read('placed'),end=read('poured'),build=project(join(dir,'rebuild'));
  const {src,data,schematic:sch}=original;
  const request=json(join(dir,'selected.json')),raw=json(join(dir,'rebuild/repour.json'));
  options??=seriesOptions(src,data,sch);
  check(options.plans.some(p=>eq(p.request,request))&&!results.some(v=>v.placed===request.placed),
   '需要同一板图和原理图上的不同布局方案');
  const plan=seriesPlan(src,data,sch,request);
  check(mid.src===plan.placed&&[mid,build,end].every(p=>p.schematic?.digest===sch.digest),'中间板图或原理图发生变化');
  const v=verifySeries(src,data,sch,request,mid.data,plan.candidate,build.src,raw,end.src,end.data).verified;
  const report=json(join(dir,'report.json'));
  check(!report.failed&&report.trial?.type==='place-series'&&eq(v,report.trial.series)&&
   eq(v,json(join(dir,'recheck.json')))&&eq(v,json(join(dir,'poured/verified.json'))),'报告与原生复检记录不一致');
  for(const p of [original,mid,build,end])p.unchanged();
  results.push(v);
 }
 return seriesPage(options,results[0],results.slice(1));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [output,...dirs]=process.argv.slice(2);
  check(output&&extname(output).toLowerCase()==='.html','用法  node compare-series.mjs 新页面.html 试验一 试验二 [试验三]');
  writeFileSync(output,compareSeries(dirs),{flag:'wx'});
  console.log('HOLD · 已回放 '+dirs.length+' 组本地结果　'+resolve(output));
 }catch(e){console.error(String(e.message).slice(0,300));process.exitCode=1}
}

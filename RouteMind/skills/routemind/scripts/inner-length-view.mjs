import {readFileSync} from 'node:fs'

// The public walkthrough and real board reports use exactly the same read-only
// plot. Neither a group selection nor a threshold change touches the request.
export function mountLengthPanel(locate,onSelect){
 const el=id=>document.getElementById(id)
 const put=(id,value)=>{el(id).textContent=value}
 const make=(tag,value='',cls='')=>{
  const child=document.createElement(tag)
  child.textContent=value
  if(cls)child.className=cls
  return child
 }
 const digits=x=>Math.abs(x)<.01&&source.toleranceMil<5?6:3
 const fmt=x=>x.toFixed(digits(x)),sign=(x,places=digits(x))=>(x>0?'+':'')+x.toFixed(places)
 const shortName=t=>t.net.replace(/^M_DATA_/,'')
 const extremes=[['lengthLongest','longest','最长'],['lengthShortest','shortest','最短']]
 const limit=el('lengthLimit'),container=el('lengthRows'),groups=el('lengthGroups')
 let source,current,selected,cells=[],outside=[]
 // Keep controls stable across changes of group or tolerance so keyboard
 // focus never jumps. Each cell identifies a physical data net.
 function matrix(){
  cells=[]
  const board=el('lengthMap')
  board.replaceChildren()
  el('lengthOverview').hidden=source.groups.length<2
  if(source.groups.length<2){
   el('lengthWorst').onclick=el('lengthWidest').onclick=null
   return
  }
  for(const group of source.groups){
   const row=make('div','','byte')
   row.append(make('b',group.group))
   for(const t of group.items){
    const cell=make('button'),state=make('small')
    cell.type='button';cell.dataset.net=t.net
    cell.append(make('span',shortName(t)),state)
    cell.onclick=()=>draw(group,t.net)
    cells.push({cell,state,t,group})
    row.append(cell)
   }
   board.append(row)
  }
  // The largest new deviation and the widest entire byte can be in
  // different groups. Keep both independent of the display threshold.
  const worst=cells.filter(x=>!x.t.retained).reduce((a,b)=>Math.abs(a.t.deltaMil)>=Math.abs(b.t.deltaMil)?a:b)
  const widest=source.groups.reduce((a,b)=>a.spreadMil>=b.spreadMil?a:b)
  put('lengthWorst','新线最大偏差　'+shortName(worst.t)+'　'+sign(worst.t.deltaMil)+' mil')
  put('lengthWidest','最大整组极差　'+widest.group+'　'+fmt(widest.spreadMil)+' mil')
  el('lengthWorst').onclick=()=>draw(worst.group,worst.t.net)
  el('lengthWidest').onclick=()=>draw(widest,widest.longest)
 }
 function overview(){
  outside=[]
  if(!cells.length)return
  const range=Number(limit.value)
  let kept=0
  for(const item of cells){
   const {cell,state,t,group}=item
   const over=!t.retained&&Math.abs(t.deltaMil)>range
   if(t.retained)kept++
   if(over)outside.push(item)
   state.textContent=t.retained?'保留':over?'超出':'新线'
   cell.className=t.retained?'kept':over?'over':'fresh'
   cell.setAttribute('aria-label',group.group+' 组 '+t.net+' '+state.textContent+'，偏差 '+sign(t.deltaMil,6)+' mil')
  }
  outside.sort((a,b)=>Math.abs(b.t.deltaMil)-Math.abs(a.t.deltaMil))
  put('lengthTotal',source.groups.length+' 组共 '+(cells.length-kept)+' 条新线，保留 '+kept+' 条。'+
   (outside.length?outside.length+' 条新线超出试看范围，按偏差从大到小查看。':'所有新线均在试看范围内。'))
  el('lengthNext').hidden=!outside.length
 }
 el('lengthNext').onclick=()=>{
  if(!outside.length)return
  const i=outside.findIndex(item=>item.t===selected)
  const {group,t}=outside[(i+1)%outside.length]
  draw(group,t.net)
 }
 function choose(t){
  selected=t
  for(const [id,key] of extremes)el(id).setAttribute('aria-pressed',String(current[key]===t.net))
  for(const item of cells)item.cell.setAttribute('aria-pressed',String(item.t===t))
  for(const row of container.children)row.setAttribute('aria-pressed',String(row.dataset.net===t.net))
  let message=t.net+'　'+t.lengthMil.toFixed(6)+' mil，相对目标 '+sign(t.deltaMil,6)+' mil。'
  if(t.retained)message+='保留线只计入整组极差，本次未调整。'
  else{
   const margin=+(source.toleranceMil-Math.abs(t.deltaMil)).toFixed(6)
   message+='距原试算范围最近边界还剩 '+margin.toFixed(6)+' mil。'
   if(t.changeMil!==undefined)message+='较未加框方案变化 '+sign(t.changeMil,6)+' mil。'
  }
  put('lengthDetail',message)
  onSelect?.(current.group,t.net)
 }
 function draw(group,net){
  current=group
  for(const tab of groups.children)tab.setAttribute('aria-pressed',String(tab.dataset.group===group.group))
  const range=Number(limit.value),fresh=group.items.filter(t=>!t.retained)
  const outside=t=>!t.retained&&Math.abs(t.deltaMil)>range
  const count=fresh.filter(outside).length
  const scale=Math.max(range,...group.items.map(t=>Math.abs(t.deltaMil)))
  const radius=source.toleranceMil<5?+(1.12*scale).toPrecision(4):
   Math.ceil(1.12*Math.max(source.toleranceMil,scale))
  put('lengthTarget',fmt(group.targetMil))
  put('lengthTargetHint',group.group+' 组 · '+fresh.length+' 条新线，'+(8-fresh.length)+' 条保留')
  put('lengthMax',fmt(group.maxDeviationMil))
  put('lengthCount','±'+range+' mil 内 '+(fresh.length-count)+' / '+fresh.length+' 条新线')
  el('lengthState').classList.toggle('alert',count>0)
  put('lengthSpread',fmt(group.spreadMil))
  for(const [id,key,label] of extremes){
   const t=group.items.find(line=>line.net===group[key]),button=el(id)
   button.textContent=label+' '+shortName(t)+(t.retained?' · 保留':' · 新线')
   button.setAttribute('aria-label',group.group+' '+label+'的'+(t.retained?'保留线':'新线')+' '+t.net+'，'+t.lengthMil.toFixed(6)+' mil')
   button.onclick=()=>choose(t)
  }
  put('lengthLeft','−'+radius)
  put('lengthRight','+'+radius+' mil')
  put('lengthBasis',!group.peers?'使用指定的平面长度表。选通对平均线长 '+fmt(group.strobeMil)+' mil，仅供比较。未验证实际时序。':
   '推算依据为选通对平均线长 '+fmt(group.strobeMil)+' mil，加上同通道另 '+group.peers+
   ' 组相对选通的长度差中位数 '+sign(group.offsetMil)+' mil。极差是同组八条线中最长与最短的差。只比较平面长度，未验证实际时序。')
  container.replaceChildren()
  for(const t of group.items){
   const row=make('button','','line')
   row.type='button';row.dataset.net=t.net
   const cls=t.retained?'old':outside(t)?'out':''
   const state=t.retained?'保留':outside(t)?'超出':'新线'
   const axis=make('span','','axis')
   axis.setAttribute('aria-hidden','true')
   axis.style.setProperty('--gap',(50-50*range/radius)+'%')
   axis.style.setProperty('--pos',(50+50*t.deltaMil/radius)+'%')
   axis.append(make('i','','zone'),make('i','','dot '+cls))
   const decimals=Math.abs(Math.abs(t.deltaMil)-range)<.0005?6:digits(t.deltaMil)
   row.append(make('span',t.net),make('span',state,'tag '+cls),make('span',fmt(t.lengthMil)),
    make('span',sign(t.deltaMil,decimals),cls),axis)
   row.setAttribute('aria-label',t.net+' '+(t.retained?'保留线':outside(t)?'新线超出试看范围':'新线')+
    '，平面长度 '+t.lengthMil+' mil，偏差 '+sign(t.deltaMil,6)+' mil')
   row.onclick=()=>choose(t)
   container.append(row)
  }
  const worst=fresh.reduce((a,b)=>Math.abs(a.deltaMil)>=Math.abs(b.deltaMil)?a:b)
  choose(group.items.find(t=>t.net===net)??worst)
 }
 function load(data,net){
  source=data
  if(data.toleranceMil<5&&!Array.from(limit.children).some(t=>t.value===String(data.toleranceMil))){
   const option=make('option','±'+data.toleranceMil+' mil（精调）')
   option.value=String(data.toleranceMil)
   limit.append(option)
  }
  limit.value=String(data.toleranceMil)
  matrix()
  overview()
  groups.replaceChildren()
  for(const g of data.groups){
   const b=make('button',g.group)
   b.type='button';b.dataset.group=g.group
   b.onclick=()=>draw(g)
   groups.append(b)
  }
  draw(data.groups.find(g=>g.items.some(t=>t.net===net))??data.groups[0],net)
 }
 function show(group,net){
  const next=source.groups.find(g=>g.group===group)
  if(!next||net&&!next.items.some(t=>t.net===net))return
  if(next!==current)draw(next,net)
  else if(net&&selected.net!==net){
   const item=current.items.find(t=>t.net===net)
   if(item)choose(item)
  }
 }
 if(locate){
  el('lengthLocate').hidden=false
  el('lengthLocate').onclick=()=>locate(current.group,selected.net,selected.retained)
 }
 limit.onchange=()=>{overview();draw(current,selected.net)}
 return {load,show}
}

export function lengthTemplate(page){
 const panel=readFileSync(new URL('inner-length-panel.html',import.meta.url),'utf8')
 return page.replace('<!--LENGTH_PANEL-->',()=>panel).replace('/*LENGTH_VIEW*/',()=>mountLengthPanel.toString())
}

// Local two-segment illustration from a checked H610 exercise. Distances
// below are perpendicular (not horizontal). The capture verifier checks
// the finite segments at every slider setting before publishing a record.
export function offsetReading(example,amount){
 const {before,neighbor,frame,widthMil,boxGapMil,wireGapMil,shiftMil}=example
 if(!Number.isInteger(amount)||amount<0||amount>50)throw Error('请在 0 至 50 mil 之间按 1 mil 调整。')
 const axis=before.offset+amount
 // A line of slope +1 has x - y = axis. Its distance from a rectangle
 // [0,w] x [0,h] is the distance from axis to [-h,w], divided by sqrt(2).
 const boxGap=Math.max(0,axis-frame[0],-frame[1]-axis)/Math.SQRT2-widthMil/2
 const wireGap=Math.abs(neighbor.offset-axis)/Math.SQRT2-widthMil
 return {boxGap,wireGap,boxOK:boxGap>=boxGapMil-1e-6,wireOK:wireGap>=wireGapMil-1e-6,
  measured:amount===shiftMil}
}

// Injected into the offline evidence page. No writer or EDA connection.
// The clipped horizontal leads in the diagram only indicate direction.
export function mountOffset(read){
 const el=id=>document.getElementById(id)
 const slider=el('offsetRange')
 const drawing=el('offsetDiagram')
 let model,drag
 const stroke=(s,n)=>{
  const x=s.start+n,y=s.start-s.offset
  return 'M -44 '+y+' H '+x+' l '+s.run+' '+s.run+' H 210'
 }
 function paint(n){
  if(!model)return
  const v=read(model,n)
  slider.value=String(n)
  slider.setAttribute('aria-valuetext','向右平移 '+n+' mil')
  el('offsetValue').textContent=n+' mil'
  el('offsetMinus').disabled=n===0
  el('offsetPlus').disabled=n===50
  el('offsetLine').setAttribute('d',stroke(model.before,n))
  el('offsetLine').setAttribute('stroke',v.boxOK&&v.wireOK?'#66e2ae':'#ffbd71')
  const gap=(id,number,ok)=>{
   const target=el(id)
   target.textContent=number<0?'铜边重叠':number.toFixed(6)+' mil'
   target.parentNode.dataset.state=ok?'clear':'near'
  }
  gap('offsetBox',v.boxGap,v.boxOK)
  gap('offsetWire',v.wireGap,v.wireOK)
  const message=v.measured?'42 mil 是本例独立重铺和重开后核对过的位置，仍需人工复核。':
   !v.boxOK?'离避让框太近，尝试向右平移。':
   !v.wireOK?'离 A11 太近，尝试减小平移量。':
    '两项局部净距都够。此位置没有做整板复检。'
  el('offsetOutcome').textContent=message
 }
 slider.oninput=()=>paint(Number(slider.value))
 // Use the rendered viewBox width for a true mil displacement. A tap
 // must not jump the line, and scrolling vertically should stay possible.
 drawing.onpointerdown=e=>{
  if(!model||drag||e.button!==0||e.isPrimary===false)return
  const scale=264/drawing.getBoundingClientRect().width
  if(!Number.isFinite(scale))return
  drag={id:e.pointerId,start:e.clientX,from:Number(slider.value),scale}
  drawing.setPointerCapture(e.pointerId)
 }
 drawing.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.id)return
  const change=Math.round((e.clientX-drag.start)*drag.scale)
  paint(Math.min(50,Math.max(0,drag.from+change)))
 }
 drawing.onpointerup=e=>{
  if(!drag||e.pointerId!==drag.id)return
  drawing.onpointermove(e)
  drag=null
 }
 drawing.onpointercancel=drawing.onlostpointercapture=e=>{
  if(!drag||e.pointerId!==drag.id)return
  paint(drag.from);drag=null
 }
 el('offsetMinus').onclick=()=>paint(Math.max(0,Number(slider.value)-1))
 el('offsetPlus').onclick=()=>paint(Math.min(50,Number(slider.value)+1))
 el('offsetOrigin').onclick=()=>paint(0)
 el('offsetRestore').onclick=()=>paint(model.shiftMil)
 return example=>{
  drag=null;model=example
  el('offsetDemo').hidden=!model
  if(!model)return
  el('offsetBase').setAttribute('d',stroke(model.before,0))
  el('offsetPeer').setAttribute('d',stroke(model.neighbor,0))
  paint(model.shiftMil)
 }
}

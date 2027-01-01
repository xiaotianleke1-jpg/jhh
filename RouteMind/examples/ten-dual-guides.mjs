// Explicit engineering choices for this derivative only, in board mil.
// These are cross-sections, search order and temporary barriers. No
// removed conductor, route cache, new hole or edited DQS is an input.
const names=ids=>ids.map(n=>'M_DATA_B'+n)
const search={gain:.1,bend:1.25,bias:1.14}
const loose={gain:.08,bend:1.4,bias:1.14}
const tight={gain:.17,bias:1.06,bend:1.4,reverse:true}
const axial={gain:0,bias:1.01,bend:.2}
const fan={reverse:true,gain:.2,bias:1.03,bend:.2,stepMil:.25}
const numeric=n=>Array.from({length:n},(_,i)=>i)
const escape=(id,ns,stages)=>({kind:'escape',id,nets:names(ns),stages})
const route=(id,ns,params={},cost=search,compact=0)=>({kind:'route',id,nets:names(ns),...params,search:cost,compact})
const bank=(id,ns)=>({kind:'bank',id,nets:names(ns)})
const terminal=(id,ns,rows,order,using)=>({kind:'terminal',id,nets:names(ns),rows,order,...(using?{using}:{})})
const across=(x,y)=>x.map(v=>[v,y])
const lower=['d3-north','d2-south','d3-south']
const north=[7440,7458,7477,7500,7520,7550,7580,7611,7644]

function coreSteps(){
 const steps=[
  escape('exit-76',[62,58,59,57,56,54,55,52,53],[
   {stepMil:.25,marginMil:46,ports:across([7443.5,7453,7483,7514,7545,7554,7564,7610,7642],-12968),
    order:[0,1,8,7,6,2,3,5,4],bias:1.3,bend:.01,simplify:true},
   {stepMil:.5,marginMil:30,ports:across([7460,7470,7483,7514,7545,7577,7608,7641,7673],-13152),
    order:numeric(9),bias:1.03,bend:.2,simplify:true}]),
  route('d7-north',[62,58,59,57,56],{start:'exit-76',reserve:[[9591.6,-14121.65],[9691.6,-14121.65]]},search,.64),
  route('d6-south',[53,52,55,54],{start:'exit-76',using:['d7-north']},loose),
  route('d7-south',[61,63,60],{caps:['up','right'],divider:true,using:['d6-south','d7-north']},loose),
  route('d5-south',[47,46,44],{caps:['up'],divider:true},{...search,gain:.23,bias:1.08},.32),
  route('d6-north',[51,48,50,49],{caps:['up','right'],divider:true,using:['d5-south']},{...search,gain:.23,bias:1.08}),
  bank('d4',numeric(8).map(i=>i+32)),
  route('d5-north',[45,41,40,42,43],{reserve:[[9591.6,-13385.55],[9691.6,-13385.55]]},search,.32),
  escape('exit-32',[26,25,24,27,18,22,21,23],[
   {...fan,marginMil:56,ports:[-11761,-11731,-11722,-11713,-11704,-11694,-11661,-11629].map(y=>[7883,y]),
    order:numeric(8).reverse()}]),
  route('d3-north',[26,25,24,27],{start:'exit-32',reserve:[[7883,-11704],[7960,-11704],[8260,-11404]]}),
  terminal('dimm-2s',[23,21,22,18],[
   [9000,-10804,-10815,-10871,-10882],[9120,-10804,-10815,-10871,-10882],
   [9183,-10769,-10781,-10836,-10848],[9270,-10804,-10815,-10871,-10882],
   [9333,-10769,-10781,-10836,-10848],[9542,-10736,-10748,-10802,-10814]
  ],[1,2,0,3],['d3-north']),
  route('d2-south',[23,21,22,18],{start:'exit-32',end:'dimm-2s',using:['d3-north']},{...search,bias:1.2},.6),
  route('d3-south',[31,29,28,30],{using:['d3-north','d2-south'],caps:['left','right']},axial),
  escape('exit-12',[12,15,17,16,20,19],[
   {...fan,marginMil:36,ports:across([7716,7738,7770,7828,7860,7892],-11315),order:numeric(6)}]),
  terminal('dimm-1s',[12,15],[
   [9000,-10469,-10480],[9120,-10469,-10480],[9183,-10435,-10447],
   [9270,-10469,-10480],[9333,-10435,-10447],[9430,-10414,-10448]
  ],[0,1]),
  terminal('dimm-2n',[17,16,20,19],[
   [9000,-10535,-10547,-10602,-10614],[9120,-10535,-10547,-10602,-10614],
   [9183,-10502,-10514,-10568,-10581],[9270,-10535,-10547,-10602,-10614],
   [9333,-10502,-10514,-10568,-10581],[9430,-10512,-10524,-10584,-10596]
  ],[0,3,1,2],['dimm-1s']),
  route('d2-north',[19,20,16,17],{start:'exit-12',end:'dimm-2n',using:[...lower,'dimm-1s'],
   reserve:[[8270,-10880],[8661,-10489],[8990,-10489]]},loose),
  route('d1-south',[12,15],{start:'exit-12',end:'dimm-1s',using:[...lower,'d2-north']},tight),
  escape('exit-01',[5,4,6,7,9,11,8,10,13],[
   {...fan,marginMil:66,ports:across(north,-11315),order:numeric(9)},
   {stepMil:1,marginMil:48,bias:1.07,bend:.3,order:numeric(9),ports:north.map((v,i)=>[v,i<4?-10960:-11315])}]),
  terminal('dimm-0s',[5,4,6,7],[
   [9000,-10068,-10079,-10134,-10146],[9120,-10068,-10079,-10134,-10146],
   [9183,-10034,-10046,-10101,-10113],[9270,-10068,-10079,-10134,-10146],
   [9333,-10034,-10046,-10101,-10113],[9542,-10000,-10012,-10067,-10079]
  ],[0,2,1,3]),
  terminal('dimm-1n',[9,11,8,10,13],[
   [9000,-10201,-10213,-10268,-10280,-10341],[9120,-10201,-10213,-10268,-10280,-10341],
   [9183,-10167,-10179,-10234,-10246,-10307],[9270,-10201,-10213,-10268,-10280,-10341],
   [9333,-10167,-10179,-10234,-10246,-10307],[9542,-10134,-10146,-10201,-10268,-10280]
  ],[4,3,2,1,0],['dimm-0s']),
  route('d1-north',[13,10,8,11,9],{start:'exit-01',end:'dimm-1n',using:['dimm-0s'],
   reserve:[[7820,-10735],[8432,-10123],[8860,-10123]]},axial),
  route('d0-south',[5,4,6,7],{start:'exit-01',end:'dimm-0s',using:['d1-north']},tight),
  bank('d0-north',[0,1,2,3]),
  {kind:'alternate',id:'second-layer',layer:22,nets:names([14]),search:{gain:0,bend:1,bias:1.1},compact:.32}
 ]
 return structuredClone(steps)
}

// Keep the already reviewed fallback layer and basic launch directions.
// No cut coordinates, elbow pitch, slot order or relief net are given.
export function automaticCorridors(){
 return {version:1,layer:20,widthMil:4.9,steps:coreSteps(),slots:[],minimumMil:4.05,autoSlot:true}
}

export function dualCorridors(){
 return {version:1,layer:20,widthMil:4.9,steps:coreSteps(),slots:[{
  nets:names([45,41,40,42,43,39,38,36,37]),cutX:7844.1,firstY:-12701.3,pitchMil:8.9,startX:7850.15,riseMil:3.7
 }]}
}

// One more approved diversion frees a ninth parallel slot. All lengths,
// exits, capacities and keepouts are still checked against the real board.
export function marginCorridors(){
 const guide=dualCorridors()
 const bank=guide.steps.find(s=>s.id==='d4')
 bank.nets=bank.nets.filter(n=>n!=='M_DATA_B37')
 guide.steps.unshift({kind:'alternate',id:'relief',layer:22,nets:names([37]),
  search:{gain:0,bias:1.1,bend:1},compact:.32})
 const slot=guide.slots[0]
 guide.slots=[{...slot,nets:slot.nets.slice(0,-1),firstY:-12701.15,pitchMil:9.01,riseMil:3.75}]
 guide.minimumMil=4.05
 return guide
}

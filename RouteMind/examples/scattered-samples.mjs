// Only predeclared exercises on the pinned public H610 are accepted.
// The strings are case selectors, not permission to edit a real project.
export const scatteredSamples=new Map([
 ['split2',{file:'h610-inner-split2',numbers:[6,22],removed:192,added:160,stale:0,
  source:'46866bf9d58cd6413eaa0d210a7cca68605b5fc316bb73744009725f033c46b4',
  candidate:'dacc2127764ee5a7163f6c823a9b759af480715411f935d205bb9e6f51c3e850'}],
 ['split8',{file:'h610-inner-split8',numbers:[5,6,12,13,14,28,29,30],removed:621,added:326,stale:57,
  source:'0e14684d1a3b982e262e15d54decdeb6eda38d65935c6b16a7cc88705a38a619',
  candidate:'cde33b0d0a1d33d4077e2752af44b5f8b5cf0e1a1b4d961f53e4e58c218045b7'}],
 ['split12',{file:'h610-inner-split12',numbers:[6,13,14,20,21,22,25,26,27,28,29,30],removed:1173,added:825,stale:97,
  source:'2bdbf4696e56316e3277822b09f303228cc77800e5d21462d7050dbc04318914',
  candidate:'633a1475d6d27f993409f86c659205e401438f6e211bdd7dcf9532ce91cf415a'}],
 ['split28',{file:'h610-inner-split28',numbers:[0,1,2,3,4,5,6,8,9,10,11,12,13,14,16,17,18,19,20,21,22,24,25,26,27,28,29,30],removed:2252,added:1554,stale:141,
  source:'d3668fa38390e01a6ed1d4a01ced2791bdbf4c294997b63a62a95ba458da6138',
  candidate:'670dc1c21ab0cfb12e8bfd714994762346b5ecc3ef8909d6caa6acb864a6f453'}],
 // Each mixed exercise keeps at least one original data line and
 // independently routes all eight lines of at least one other byte.
 ['mix9',{file:'h610-inner-mix9',numbers:[6,16,17,18,19,20,21,22,23],removed:1150,added:827,stale:1,
  source:'39ed85b1ab211c18537f2cd3da5ea6c946426f8d1f557f500b68b96aed7ebec3',
  candidate:'6635c02cf536be51efef793d2c89617b7fe2df8a6478af0aa78012da1c3a9df7'}],
 ['mix16',{file:'h610-inner-mix16',numbers:[5,6,12,13,14,16,17,18,19,20,21,22,23,28,29,30],removed:1693,added:888,stale:58,
  source:'2abc6f4f6b1604a47202ae705ea724b86a450837a679d57f5e5a2564d10cc252',
  candidate:'8c4877658ca7e9085a0873952c715e1fe24d27f707fe91c3952ed3056574a122'}],
 ['mix29',{file:'h610-inner-mix29',numbers:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,16,17,18,19,20,21,22,24,25,26,27,28,29,30],removed:2318,added:1590,stale:140,
  source:'7e195511687aa532f8eac534c9e33f48b47442fad4360b5707515672fc7d9723',
  candidate:'850bc3a0881441b9026e9ab52846a6d99a55fc096e6c068d075e18d5f4b03aca'}],
 ['mix30',{file:'h610-inner-mix30',numbers:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,24,25,26,27,28,29,30],removed:2423,added:1710,stale:137,
  source:'bbdd6a526a130e77c2e9a1c6bbaf0e899711aeaca74dceeed5c773bb7500b34c',
  candidate:'858744c30bb2db700884b63365ae88375ae3a77df3b3b185e30d43eed8a54a5b'}],
 ['mix31',{file:'h610-inner-mix31',numbers:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],removed:2619,added:1693,stale:135,
  source:'ccda2bda2a2a834b578c874f86aaa4a9b13ba5f3abbf54600c0ea8d22a6157de',
  candidate:'7d1a23386d4f584261ebcb1d1fe9ae63ff8b84e8efdefd340f759a4404081c44'}]
])
// Hold A22 fixed as a missing network. Switching A6 to A3 is the only
// change in the inputs. This refusal never has a candidate hash.
export const crossStop={key:'split2-blocked',file:'h610-inner-split2-blocked',numbers:[3,22],removed:132,blocked:true,
 source:'dcb33fb4efbc426856b130a611004b6e28e8c94566b6c8e3cccc6344dc7c977a'}
export const scatteredExercises=new Map([...scatteredSamples,[crossStop.key,crossStop]])
// Same input as split28. This is a separate checked result, not another
// input selector. Its box is also the one used by the 32-line exercise.
export const manualSample={...scatteredSamples.get('split28'),key:'split28-manual',file:'h610-inner-split28-manual',
 avoid:[[8730,-10249,8770,-10225]],candidate:'f6c41ccf89919c8f56210213a78a623bfb7199905c0e874a7733118469388e67'}
export const scatteredRecordsByKey=new Map([...scatteredExercises,[manualSample.key,manualSample]])
export const indicesOf=spec=>[...new Set(spec.numbers.map(i=>Math.floor(i/8)))]
export const scatteredNames=spec=>spec.numbers.map(i=>'M_DATA_A'+i)
export const distributionOf=spec=>indicesOf(spec).map(i=>({
 group:'A/'+i,routed:spec.numbers.filter(n=>Math.floor(n/8)===i).map(n=>'M_DATA_A'+n)
}))

// Build directly from the pinned easyeda-agent solver, without changing the checkout.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, mkdirSync, writeFileSync, lstatSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const [src, dst, go = 'go'] = process.argv.slice(2)
if (!src || !dst) throw Error('usage: node build.mjs <easyeda-agent> <new-output-dir> [go]')
const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const files = ['LICENSE','go.mod','go.sum']
function scan(dir) {
  if (!lstatSync(join(src,dir)).isDirectory()) throw Error('Expected directory ' + dir)
  for (const item of readdirSync(join(src,dir), {withFileTypes:true})) {
    const path = dir + '/' + item.name
    if (item.isDirectory()) scan(path)
    else if (item.isFile() && /\.(go|json)$/.test(path)) files.push(path)
  }
}
for (const pkg of ['pcbmodel','pcblayout','pcbrouting','pcbsolve']) scan('pkg/' + pkg)
const input = new Map(), hash = createHash('sha256')
for (const path of files.sort()) {
  const data = read(join(src,path))
  hash.update(path + '\0' + data + '\0')
  input.set(path, data)
}
// zhoushoujianwork/easyeda-agent at add9e801a3351d8d56f85c3bb6a3749bca8f22c3
const digest = hash.digest('hex')
if (digest !== '30397e789098e2faa6c82e7f5ac302ae15287fecb56606b72af267410b91e922') {
  throw Error('Unexpected upstream contents, refusing to build. Digest ' + digest)
}
function patch(path, old, replacement) {
  const s = input.get(path)
  if (s.split(old).length !== 2) throw Error('Expected exactly one match in ' + path)
  input.set(path,s.replace(old, () => replacement))
}
function extend() {
  const layout = 'pkg/pcblayout/layout.go', solve = 'pkg/pcbsolve/solve.go', geo = 'pkg/pcbsolve/geometry.go'
  patch(layout, 'type Request struct {', 'type Request struct {\n\tJHHMultilayer bool `json:"jhhMultilayer,omitempty"`')
  patch(layout, 'board.Validate(true)', 'board.Validate(!r.JHHMultilayer)')
  patch(solve, 'type Demand struct {', 'type Demand struct {\n\tGap *TraceGap `json:"gap,omitempty"`\n\tReferenceLayer int `json:"referenceLayer,omitempty"`')
  const validate = 'func (r Request) Validate(board pcbmodel.Board) error {'
  patch(solve, validate, validate + '\n\tif r.Layout.JHHMultilayer { if err := validateStack(board, r); err != nil { return err } } else { for _, d := range r.Routing.Demands { if d.ReferenceLayer != 0 || d.Gap != nil { return fmt.Errorf("reference or gap requires a multilayer board") } } }')
  patch(solve, 'd.MaxVias > 2', '(d.MaxVias > 2 && (!r.Layout.JHHMultilayer || d.MaxVias > pcbrouting.MaxLayerVias))')
  const joint = '\tjointReq, demandMap := jointRequest(req)'
  patch(solve, joint, joint+'\n\tif r, fixed, err := checkPlannedSet(ctx, board, req, jointReq, demandMap); fixed { return r, nil, err }')
  const anchor = '\tfrom, _, _ := board.Pad(d.From)'
  patch(geo, anchor, '\tif len(board.Stackup.Copper) > 2 { return multiCandidates(ctx, board, req, d, selected, remaining, observe) }\n' + anchor)
  const check = 'd := demands[generic.ID]'
  patch(geo, check, check + '\n\t\tif len(board.Stackup.Copper) > 2 { return checkMulti(ctx, board, req, d, candidate, selected) }')
  input.set('pkg/pcbsolve/multilayer.go', read(join(here,'multilayer.go')))
  input.set('pkg/pcbsolve/gaps.go', read(join(here,'gaps.go')))
}
const root = resolve(dst)
mkdirSync(root)
const env = {...process.env, GOENV:'off', GOWORK:'off', GOTOOLCHAIN:'local', GOPROXY:'off', CGO_ENABLED:'0', GOFLAGS:'-mod=readonly'}
for (const name of ['baseline','jhhsolver']) {
  const cwd = join(root,name+'-src')
  if (name === 'jhhsolver') extend()
  const enable = name === 'baseline' ? '' : 'job.Request.Layout.JHHMultilayer = len(job.Board.Stackup.Copper) > 2'
  input.set('cmd/jhhsolver/main.go', read(join(here,'main.go')).replace('// JHH_ENABLE',enable))
  for (const [path,s] of input) {
    const file = join(cwd,path)
    mkdirSync(dirname(file),{recursive:true})
    writeFileSync(file,s,{flag:'wx'})
  }
  const exe = join(root,name + (process.platform === 'win32' ? '.exe' : ''))
  execFileSync(go,['build','-trimpath','-buildvcs=false','-o',exe,'./cmd/jhhsolver'],{cwd,env,stdio:'inherit'})
  execFileSync(go,['test','-count=1','-timeout=150s','./pkg/...'],{cwd,env,stdio:'inherit'})
  console.log(exe)
}

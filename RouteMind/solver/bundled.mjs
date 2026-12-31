// The Windows build is opt-in by hash. An arbitrary executable next to
// a downloaded project is never selected as the built-in solver.
import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

export const solverDigest='0a32afed76705f95c90063b6d75f1d4701e8511a98e49d4f2c7df81143779f74'
export function bundledSolver(file=fileURLToPath(new URL('./jhhsolver.exe',import.meta.url))){
 if(existsSync(file)&&createHash('sha256').update(readFileSync(file)).digest('hex')===solverDigest)return file
}

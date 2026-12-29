// The Windows build is opt-in by hash. An arbitrary executable next to
// a downloaded project is never selected as the built-in solver.
import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

export const solverDigest='d3f91d6656d6a4c69a11d6d7eea059e792c4e4344d6be89b1af796f0e0f3eef5'
export function bundledSolver(file=fileURLToPath(new URL('./jhhsolver.exe',import.meta.url))){
 if(existsSync(file)&&createHash('sha256').update(readFileSync(file)).digest('hex')===solverDigest)return file
}

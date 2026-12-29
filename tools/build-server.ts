// finishes a production build: bundles the server into one file, and squeezes everything the browser
// downloads, so the server can send it as it is.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')

await build({
  entryPoints: [join(root, 'src/server/main.ts')],
  outfile: join(root, 'dist/server/main.js'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  // ws is commonjs and asks for node's own modules with require
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
})

const SQUEEZABLE = /\.(html|js|css|svg|json|bin|wasm)$/
let [before, after] = [0, 0]
for (const name of readdirSync(join(root, 'dist/client'), { recursive: true, encoding: 'utf8' })) {
  const path = join(root, 'dist/client', name)
  if (!SQUEEZABLE.test(name) || statSync(path).size < 1024) continue
  const plain = readFileSync(path)
  const small = brotliCompressSync(plain, { params: { [constants.BROTLI_PARAM_QUALITY]: 10, [constants.BROTLI_PARAM_SIZE_HINT]: plain.length } })
  writeFileSync(`${path}.br`, small)
  before += plain.length
  after += small.length
}
console.log(`compressed ${(before / 1e6).toFixed(1)} MB to ${(after / 1e6).toFixed(1)} MB`)

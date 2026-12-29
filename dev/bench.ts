// a bare page for looking at the picture without playing: only in development, never built
import { DefaultLoadingManager, Quaternion, Vector3 } from 'three'
import { BLOCKS, FRAME_HEIGHT, SHEET_Y } from '../src/shared/layout.ts'
import { handleAzimuth, restingPlace } from '../src/client/render/mallet.ts'
import type { LookId } from '../src/client/render/looks.ts'
import type { Quality } from '../src/client/render/quality.ts'
import { loadPenguin } from '../src/client/render/penguin-model.ts'
import { Stage } from '../src/client/render/stage.ts'

const loaded = new Promise<void>((done) => (DefaultLoadingManager.onLoad = () => setTimeout(done, 50)))

const ask = new URLSearchParams(location.search)
const number = (name: string, fallback: number): number => Number(ask.get(name) ?? fallback)

const canvas = document.querySelector('canvas')!
const stage = new Stage(canvas, (ask.get('quality') ?? 'high') as Quality['name'])
await stage.show((ask.get('look') ?? 'ice') as LookId)

for (const name of (ask.get('off') ?? '').split(',').filter(Boolean)) Object.assign(stage.quality, { [name]: name === 'samples' || name === 'iceSteps' ? 1 : false })
const gone = new Set((ask.get('gone') ?? '').split(',').filter(Boolean).map(Number))
const level = new Quaternion()
for (const block of BLOCKS) {
  if (gone.has(block.index)) {
    const p = new Vector3(block.x * 1.9 + 8, ask.get('look') === 'arctic' ? -9 : 14, block.z * 1.9 + 5)
    stage.blocks.place(block.index, 'fallen', p, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), block.index))
  } else {
    stage.blocks.place(block.index, 'sheet', new Vector3(block.x, SHEET_Y, block.z), level)
  }
}
if (!ask.has('bare')) {
  const penguin = await loadPenguin()
  penguin.group.position.set(0, FRAME_HEIGHT, 0)
  penguin.group.rotation.y = number('turn', 0.3)
  penguin.setShells(stage.quality.featherShells)
  penguin.bones.wingL.rotation.z = -number('wing', 0.42)
  penguin.bones.wingR.rotation.z = number('wing', 0.42)
  stage.scene.add(penguin.group)
  stage.coat()
}
for (let n = 0; n < number('hits', 0); n++) {
  stage.blocks.strike([25, 26, 27, 20, 22][n % 5]!, Math.sin(n * 7.3) * 11, Math.cos(n * 4.1) * 11, 0.25 + 0.7 * Math.abs(Math.sin(n * 2.7)), n + 1)
}
console.log(((gl) => gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')!.UNMASKED_RENDERER_WEBGL))(stage.renderer.getContext()))

const target = BLOCKS[number('aim', 27)]!
stage.mallets[0].pose(target.x, target.z, FRAME_HEIGHT, number('raise', 40), handleAzimuth(target.x, target.z, 0))
const rest = restingPlace(1)
stage.mallets[1].pose(rest.x, rest.z, rest.surface, 24, handleAzimuth(rest.x, rest.z, 1))

const [azimuth, elevation, distance] = [number('az', 14), number('el', 40), number('dist', 620)]
const [a, e] = [(azimuth * Math.PI) / 180, (elevation * Math.PI) / 180]
const look = new Vector3(number('tx', 0), number('ty', 92), number('tz', 0))
stage.camera.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(distance).add(look)
stage.camera.lookAt(look)
stage.resize()

await loaded
stage.render(0)
stage.renderer.getContext().finish()
let started = performance.now()
let frames = 0
const pixel = new Uint8Array(4)
if (ask.has('nobg')) stage.scene.background = null
if (ask.has('noshadow')) stage.sun.castShadow = false
const gl = stage.renderer.getContext() as WebGL2RenderingContext
const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
if (ask.has('time') && timer) {
  // time every pass on the graphics chip itself. draw() and run() are where the pipeline starts one
  type Passes = Record<'draw' | 'run', (...args: unknown[]) => void>
  const pipeline = (stage as unknown as { pipeline: Passes }).pipeline
  const names = new Map(Object.entries(pipeline).map(([name, value]) => [value as unknown, name]))
  const asked: Array<[string, WebGLQuery]> = []
  for (const kind of ['draw', 'run'] as const) {
    const plain = pipeline[kind].bind(pipeline)
    pipeline[kind] = (...args) => {
      const query = gl.createQuery()!
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
      plain(...args)
      gl.endQuery(timer.TIME_ELAPSED_EXT)
      asked.push([kind === 'draw' ? `layer ${args[2]}` : names.get(args[0]) ?? '?', query])
    }
  }
  for (let n = 0; n < 6; n++) stage.render(n)
  asked.length = 0
  const cpu = performance.now()
  for (let n = 0; n < 8; n++) stage.render(n)
  const cpuTime = (performance.now() - cpu) / 8
  await new Promise((done) => setTimeout(done, 700))
  const sums = new Map<string, number>()
  for (const [name, query] of asked) sums.set(name, (sums.get(name) ?? 0) + Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 8e6)
  const total = [...sums.values()].reduce((a, b) => a + b, 0)
  console.log(`gpu ${total.toFixed(1)} ms, cpu ${cpuTime.toFixed(1)} ms: ${[...sums].map(([name, ms]) => `${name} ${ms.toFixed(1)}`).join(', ')}`)
}
const loop = (): void => {
  stage.render(performance.now() / 1000)
  // reading a pixel back is the only way to be sure the graphics chip is done
  stage.renderer.getContext().readPixels(0, 0, 1, 1, 6408, 5121, pixel)
  if (frames === 0) started = performance.now()
  if (++frames < number('frames', 3)) requestAnimationFrame(loop)
  else document.title = `done ${((performance.now() - started) / Math.max(1, frames - 1)).toFixed(1)}`
}
loop()

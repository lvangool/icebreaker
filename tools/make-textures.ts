// downloads the public domain (CC0) light captures and surface scans from Poly Haven and packs them for
// the web. the results are committed, so this only needs to run again to change them.
//   node tools/make-textures.ts <folder for the originals>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { FloatType } from 'three'
import sharp from 'sharp'

const SOURCE = 'https://dl.polyhaven.org/file/ph-assets'
const originals = resolve(process.argv[2] ?? 'originals')
const output = resolve(import.meta.dirname, '../src/client/assets')
mkdirSync(originals, { recursive: true })
mkdirSync(output, { recursive: true })

async function fetchOriginal(path: string): Promise<string> {
  const file = join(originals, path.split('/').at(-1)!)
  if (!existsSync(file)) {
    const response = await fetch(`${SOURCE}/${path}`)
    if (!response.ok) throw new Error(`${path}: ${response.status}`)
    writeFileSync(file, new Uint8Array(await response.arrayBuffer()))
  }
  return file
}

/**
 * squeeze an hdr panorama into an ordinary 8 bit image. light x is stored as x / (1 + x), then in srgb.
 * the page turns it back. only the disc of the sun is too bright for this, and a lamp stands in for that
 */
async function packPanorama(name: string, size: '1k' | '2k', quality: number): Promise<void> {
  const file = await fetchOriginal(`HDRIs/hdr/${size}/${name}_${size}.hdr`)
  const bytes = readFileSync(file)
  const image = new HDRLoader().setDataType(FloatType).parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  const { width, height, data } = image as unknown as { width: number; height: number; data: Float32Array }

  let brightest = 0
  let direction = 0
  const packed = Buffer.alloc(width * height * 3)
  for (let i = 0; i < width * height; i++) {
    const light = data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!
    if (light > brightest) [brightest, direction] = [light, i]
    for (let c = 0; c < 3; c++) {
      const squeezed = data[i * 4 + c]! / (1 + data[i * 4 + c]!)
      const srgb = squeezed <= 0.0031308 ? squeezed * 12.92 : 1.055 * squeezed ** (1 / 2.4) - 0.055
      packed[i * 3 + c] = Math.round(Math.min(1, srgb) * 255)
    }
  }
  await sharp(packed, { raw: { width, height, channels: 3 } })
    .webp({ quality, effort: 6, smartSubsample: true })
    .toFile(join(output, `${name}.webp`))
  const u = (direction % width) / width
  const v = Math.floor(direction / width) / height
  console.log(`${name}: brightest ${(brightest / 3).toFixed(0)} at u ${u.toFixed(3)} v ${v.toFixed(3)}`)
}

async function packSurface(name: string, maps: string[], size: number, quality: number, suffix = ''): Promise<void> {
  for (const map of maps) {
    const file = await fetchOriginal(`Textures/jpg/2k/${name}/${name}_${map}_2k.jpg`)
    await sharp(file).resize(size, size).webp({ quality, effort: 6 }).toFile(join(output, `${name}_${map}${suffix}.webp`))
  }
}

await packPanorama('horn-koppe_snow', '2k', 88)
await packPanorama('lythwood_room', '1k', 88)
await packPanorama('warm_bar', '2k', 86)
await packSurface('wood_table_worn', ['diff', 'nor_gl', 'arm'], 2048, 82)
// a phone has a small screen and little memory
await packSurface('wood_table_worn', ['diff', 'nor_gl', 'arm'], 1024, 82, '_small')
await packSurface('snow_02', ['diff', 'nor_gl', 'arm'], 1024, 80)

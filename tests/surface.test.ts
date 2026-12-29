import { ImageLoader } from 'three'
import { beforeEach, expect, test, vi } from 'vitest'

// each test starts without any textures
let surface: typeof import('../src/client/render/surface.ts')
let decode: () => Promise<void>
const image = { width: 4, height: 4, decode: () => decode() } as unknown as HTMLImageElement
const download = vi.spyOn(ImageLoader.prototype, 'loadAsync')

beforeEach(async () => {
  vi.resetModules()
  decode = () => Promise.resolve()
  download.mockReset().mockResolvedValue(image)
  surface = await import('../src/client/render/surface.ts')
})

test('a file that two things ask for is loaded once', () => {
  expect(surface.loadMap('wood.webp')).toBe(surface.loadMap('wood.webp'))
  expect(surface.loadMap('snow.webp')).not.toBe(surface.loadMap('wood.webp'))
  expect(download).toHaveBeenCalledTimes(2)
})

test('a texture is only ready when its image is unpacked', async () => {
  let unpacked = (): void => {}
  decode = () => new Promise((done) => (unpacked = done))
  const texture = surface.loadMap('wood.webp')
  let ready = false
  const waiting = surface.mapsReady().then(() => (ready = true))
  await new Promise((done) => setTimeout(done, 5))
  expect(ready).toBe(false)
  expect(texture.version).toBe(0)
  unpacked()
  await waiting
  expect(texture.image).toBe(image)
  expect(texture.version).toBe(1)
})

test('a download that failed is tried again, and fills the texture that is already in use', async () => {
  download.mockRejectedValueOnce(new Error('offline'))
  const texture = surface.loadMap('wood.webp')
  await expect(surface.mapsReady()).rejects.toThrow('offline')
  await surface.mapsReady()
  expect(texture.image).toBe(image)
  await surface.mapsReady()
  expect(download).toHaveBeenCalledTimes(2)
})

import { BufferAttribute, BufferGeometry } from 'three'

// meshes made by the scripts in tools/, see saveMesh there for the layout

export interface MeshHeader {
  count: number
  corners: number
  /** steps per mm */
  scale: number
  skinned: boolean
  bones?: Array<{ name: string; parent: number; at: readonly [number, number, number] }>
}

export async function loadMesh(url: string): Promise<{ geometry: BufferGeometry; header: MeshHeader }> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`could not load ${url}: ${response.status}`)
  const file = await response.arrayBuffer()
  const length = new DataView(file).getUint32(0, true)
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as MeshHeader
  const { count, scale } = header

  let at = Math.ceil((4 + length) / 4) * 4
  const places = new Int16Array(file, at, count * 4); at += count * 8
  const turns = new Int8Array(file, at, count * 4); at += count * 4
  const position = new Float32Array(count * 3)
  const normal = new Float32Array(count * 3)
  const part = new Float32Array(count)
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) {
      position[v * 3 + k] = places[v * 4 + k]! / scale
      normal[v * 3 + k] = turns[v * 4 + k]! / 127
    }
    part[v] = places[v * 4 + 3]!
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('normal', new BufferAttribute(normal, 3))
  geometry.setAttribute('part', new BufferAttribute(part, 1))
  if (header.skinned) {
    geometry.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(file.slice(at, at + count * 4)), 4)); at += count * 4
    geometry.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(file.slice(at, at + count * 4)), 4, true)); at += count * 4
  }
  geometry.setIndex(new BufferAttribute(new Uint16Array(file.slice(at, at + header.corners * 2)), 1))
  return { geometry, header }
}

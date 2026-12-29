import { BufferAttribute, BufferGeometry } from 'three'

// blocks and plastic parts are built by sweeping a profile around a rounded square, which gives exact
// normals on every soft edge. those thin highlights along the edges are what makes a block look solid.

interface Ring {
  /** how far in from the outline, and how high */
  inset: number
  y: number
  /** direction of the surface: outward along the outline, and up */
  out: number
  up: number
}

interface OutlinePoint {
  x: number
  z: number
  nx: number
  nz: number
}

function roundedSquare(half: number, radius: number, steps: number): OutlinePoint[] {
  const points: OutlinePoint[] = []
  const inner = half - radius
  for (const [sx, sz, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) {
    for (let s = 0; s <= steps; s++) {
      const angle = ((from + s / steps) * Math.PI) / 2
      const [nx, nz] = [Math.cos(angle), Math.sin(angle)]
      points.push({ x: sx * inner + nx * radius, z: sz * inner + nz * radius, nx, nz })
    }
  }
  return points
}

/** a quarter circle from facing up to facing out, or on from out to down */
function bevel(radius: number, y: number, inset: number, direction: 'top' | 'bottom', steps: number): Ring[] {
  return Array.from({ length: steps + 1 }, (_, s) => {
    const t = ((s / steps) * Math.PI) / 2
    return direction === 'top'
      ? { inset: inset + radius * (1 - Math.sin(t)), y: y - radius * (1 - Math.cos(t)), out: Math.sin(t), up: Math.cos(t) }
      : { inset: inset + radius * (1 - Math.cos(t)), y: y + radius * (1 - Math.sin(t)), out: Math.cos(t), up: -Math.sin(t) }
  })
}

function sweep(outline: OutlinePoint[], rings: Ring[], caps: { first: boolean; last: boolean }): BufferGeometry {
  const position: number[] = []
  const normal: number[] = []
  const index: number[] = []
  const n = outline.length

  for (const ring of rings) {
    for (const point of outline) {
      position.push(point.x - point.nx * ring.inset, ring.y, point.z - point.nz * ring.inset)
      normal.push(point.nx * ring.out, ring.up, point.nz * ring.out)
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let p = 0; p < n; p++) {
      const a = r * n + p, b = r * n + ((p + 1) % n), c = a + n, d = b + n
      index.push(a, b, c, b, d, c)
    }
  }

  const cap = (ring: Ring, up: number): void => {
    const centre = position.length / 3
    position.push(0, ring.y, 0)
    normal.push(0, up, 0)
    for (const point of outline) {
      position.push(point.x - point.nx * ring.inset, ring.y, point.z - point.nz * ring.inset)
      normal.push(0, up, 0)
    }
    for (let p = 0; p < n; p++) {
      const a = centre + 1 + p, b = centre + 1 + ((p + 1) % n)
      if (up > 0) index.push(centre, b, a)
      else index.push(centre, a, b)
    }
  }
  if (caps.first) cap(rings[0]!, 1)
  if (caps.last) cap(rings.at(-1)!, -1)

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  geometry.setIndex(index)
  return geometry
}

/** a solid block, as cut from ice */
export function solidBlock(half: number, height: number, corner = 2.2, edge = 1.3): BufferGeometry {
  const h = height / 2
  const rings = [...bevel(edge, h, 0, 'top', 4), ...bevel(edge, -h, 0, 'bottom', 3)]
  return sweep(roundedSquare(half, corner, 4), rings, { first: true, last: true })
}

/** a block of the toy: an open box, closed on top and hollow underneath */
export function hollowBlock(half: number, height: number, wall = 1.8): BufferGeometry {
  const h = height / 2
  const edge = 0.9
  const rings: Ring[] = [
    ...bevel(edge, h, 0, 'top', 4),
    ...bevel(0.5, -h, 0, 'bottom', 2),
    // around the open rim, up the inside, and across the underside of the top
    { inset: wall, y: -h, out: 0, up: -1 },
    { inset: wall, y: -h, out: -1, up: 0 },
    { inset: wall, y: h - wall, out: -1, up: 0 },
  ]
  const geometry = sweep(roundedSquare(half, 2.4, 4), rings, { first: true, last: false })
  const inside = sweep(roundedSquare(half, 2.4, 4), [{ inset: wall, y: h - wall, out: 0, up: -1 }], { first: false, last: true })
  return merge([geometry, inside])
}

/** join geometries that all carry a position, a normal and an index */
export function merge(parts: BufferGeometry[]): BufferGeometry {
  const position: number[] = []
  const normal: number[] = []
  const index: number[] = []
  for (const part of parts) {
    const offset = position.length / 3
    const p = part.getAttribute('position')
    const n = part.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i))
      normal.push(n.getX(i), n.getY(i), n.getZ(i))
    }
    const source = part.getIndex()
    const count = source ? source.count : p.count
    for (let i = 0; i < count; i++) index.push(offset + (source ? source.getX(i) : i))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  geometry.setIndex(index)
  return geometry
}

/** a box with soft edges, with its middle at the origin */
export function softBox(width: number, height: number, depth: number, edge: number): BufferGeometry {
  const half = Math.max(width, depth) / 2
  const geometry = sweep(
    roundedSquare(half, edge, 3),
    [...bevel(edge, height / 2, 0, 'top', 3), ...bevel(edge, -height / 2, 0, 'bottom', 3)],
    { first: true, last: true },
  )
  // stretch the straight parts only, so the edges keep their radius
  const p = geometry.getAttribute('position')
  const [dx, dz] = [half - width / 2, half - depth / 2]
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)]
    if (x !== 0) p.setX(i, x - Math.sign(x) * dx)
    if (z !== 0) p.setZ(i, z - Math.sign(z) * dz)
  }
  return geometry
}

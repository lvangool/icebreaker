import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { ROOM_CODE } from '../shared/protocol.ts'

// the built game, served as plain files. the build leaves a .br copy beside everything worth compressing.

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  // rapier compiles its physics from wasm, and textures are drawn into blobs
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob: ws: wss:; frame-ancestors 'none'",
}

export async function serveFile(root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }

  const path = requestedPath(request.url ?? '/')
  const file = path && join(root, path)
  if (!file || !file.startsWith(root + sep)) {
    response.writeHead(400).end()
    return
  }

  const acceptsBrotli = /\bbr\b/.test(String(request.headers['accept-encoding'] ?? ''))
  const compressed = acceptsBrotli ? await fileSize(`${file}.br`) : null
  const size = compressed ?? (await fileSize(file))
  if (size === null) {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found')
    return
  }

  response.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Content-Length': size,
    Vary: 'Accept-Encoding',
    // everything under assets/ carries a hash in its name, so it can be kept for ever
    'Cache-Control': path.startsWith(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...(compressed === null ? {} : { 'Content-Encoding': 'br' }),
  })
  if (request.method === 'HEAD') response.end()
  else createReadStream(compressed === null ? file : `${file}.br`).on('error', () => response.destroy()).pipe(response)
}

/** the file a url asks for. a room link such as /BCDF is the game itself */
function requestedPath(url: string): string | null {
  try {
    const { pathname } = new URL(url, 'http://localhost')
    const path = decodeURIComponent(pathname)
    if (path === '/' || ROOM_CODE.test(path.slice(1))) return `${sep}index.html`
    return path.includes('\0') ? null : normalize(path)
  } catch {
    return null
  }
}

async function fileSize(file: string): Promise<number | null> {
  try {
    const info = await stat(file)
    return info.isFile() ? info.size : null
  } catch {
    return null
  }
}

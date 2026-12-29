import { ShaderChunk } from 'three'

// the engine's soft shadows take 5 samples, which shows as grain on a wide, soft edge. take 14 instead.

const SAMPLES = 14

export function softenShadows(): void {
  const chunk = ShaderChunk.shadowmap_pars_fragment
  const from = chunk.indexOf('shadow = (', chunk.indexOf('float getShadow( sampler2DShadow'))
  const to = chunk.indexOf(') * 0.2;', from)
  if (from < 0 || to < 0) return
  const samples = Array.from({ length: SAMPLES }, (_, n) =>
    `texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${n}, ${SAMPLES}, phi ) * radius, shadowCoord.z ) )`)
  ShaderChunk.shadowmap_pars_fragment =
    `${chunk.slice(0, from)}shadow = ( ${samples.join(' + ')} ) / ${SAMPLES}.0;${chunk.slice(to + ') * 0.2;'.length)}`
}

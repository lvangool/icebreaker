import { Color, Mesh, PlaneGeometry, type Quaternion, ShaderMaterial, Vector2, type Vector3 } from 'three'
import { BLOCK_HEIGHT, PITCH } from '../../shared/layout.ts'
import { LAYER } from './pipeline.ts'

/** shows which block will be hit, where, and how hard: an outline on the block and a ring that fills up */
export class Marker {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>
  private shown = 0

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(PITCH, PITCH).rotateX(-Math.PI / 2), new ShaderMaterial({
      uniforms: { color: { value: new Color() }, spot: { value: new Vector2() }, power: { value: 0 }, shown: { value: 0 }, committed: { value: 0 } },
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vAt;
        uniform vec3 color; uniform vec2 spot; uniform float power, shown, committed;
        void main() {
          vec2 q = abs(vAt) - ${(PITCH / 2 - 3.6).toFixed(1)};
          float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 2.2;
          float blur = fwidth(edge) + 0.12;
          float line = 1.0 - smoothstep(0.38, 0.38 + blur, abs(edge));
          float glow = exp(-abs(edge) * 1.1) * 0.3;
          vec2 d = vAt - spot;
          float r = length(d);
          float turn = fract(atan(d.x, -d.y) / 6.2831853 + 1.0);
          float ring = 1.0 - smoothstep(0.42, 0.42 + blur, abs(r - 5.4));
          float filled = step(turn, power) * step(0.001, power);
          float dot_ = 1.0 - smoothstep(0.7, 0.7 + blur, r);
          float a = max(line * mix(0.75, 1.0, committed) + glow, max(ring * mix(0.22, 1.0, filled), dot_ * 0.8));
          gl_FragColor = vec4(mix(color, vec3(1.6), filled * ring * 0.55), a * shown);
        }`,
      transparent: true, depthWrite: false,
    }))
    this.mesh.layers.set(LAYER.spray)
    this.mesh.visible = false
    this.mesh.renderOrder = -1
  }

  show(color: Color, block: { position: Vector3; rotation: Quaternion }, x: number, z: number, power: number, committed: boolean): void {
    const { uniforms } = this.mesh.material
    uniforms.color!.value.copy(color)
    uniforms.spot!.value.set(x, z)
    uniforms.power!.value = power
    uniforms.committed!.value = committed ? 1 : 0
    this.mesh.quaternion.copy(block.rotation)
    this.mesh.position.set(0, BLOCK_HEIGHT / 2 + 0.4, 0).applyQuaternion(block.rotation).add(block.position)
    this.shown = 1
  }

  update(dt: number, wanted: boolean): void {
    if (!wanted) this.shown = Math.max(0, this.shown - dt * 7)
    this.mesh.material.uniforms.shown!.value = this.shown
    this.mesh.visible = this.shown > 0
  }
}

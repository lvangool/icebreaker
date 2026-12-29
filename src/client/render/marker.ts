import { Color, Mesh, PlaneGeometry, type Quaternion, ShaderMaterial, Vector2, type Vector3 } from 'three'
import { BLOCK_HEIGHT, PITCH } from '../../shared/layout.ts'
import { LAYER } from './pipeline.ts'

/** mm from the spot to the ring around it */
const RING = 5.4

/** shows how hard a hit will be, while the mallet is being raised: a ring that fills up where it will land */
export class Marker {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>
  private shown = 0

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(PITCH, PITCH).rotateX(-Math.PI / 2), new ShaderMaterial({
      uniforms: { color: { value: new Color() }, spot: { value: new Vector2() }, power: { value: 0 }, shown: { value: 0 } },
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vAt;
        uniform vec3 color; uniform vec2 spot; uniform float power, shown;
        void main() {
          vec2 d = vAt - spot;
          float r = length(d);
          float blur = fwidth(r) + 0.12;
          float turn = fract(atan(d.x, -d.y) / 6.2831853 + 1.0);
          float ring = 1.0 - smoothstep(0.42, 0.42 + blur, abs(r - ${RING.toFixed(1)}));
          float filled = step(turn, power) * step(0.001, power);
          float dot_ = 1.0 - smoothstep(0.7, 0.7 + blur, r);
          float a = max(ring * mix(0.22, 1.0, filled), dot_ * 0.8);
          // a dark edge, or it is lost on white plastic
          float edge = 0.42 * max(1.0 - smoothstep(0.5, 2.0, abs(r - ${RING.toFixed(1)})), 1.0 - smoothstep(0.8, 2.2, r));
          vec3 bright = mix(color, vec3(1.6), filled * ring * 0.55);
          float cover = max(a, edge);
          // most of this square is empty, and there it must not divide by nothing
          gl_FragColor = vec4(bright * a / max(cover, 0.001), cover * shown);
        }`,
      transparent: true, depthWrite: false,
    }))
    this.mesh.layers.set(LAYER.spray)
    this.mesh.visible = false
    this.mesh.renderOrder = -1
  }

  show(color: Color, block: { position: Vector3; rotation: Quaternion }, x: number, z: number, power: number): void {
    const { uniforms } = this.mesh.material
    uniforms.color!.value.copy(color)
    uniforms.spot!.value.set(x, z)
    uniforms.power!.value = power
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

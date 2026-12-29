/** a value that chases its target like a weight on a spring */
export class Spring {
  value: number
  velocity = 0
  target: number
  private readonly stiffness: number
  private readonly friction: number

  /** `beats` is how many times a second it would swing, `damping` 1 stops it from swinging at all */
  constructor(value: number, beats: number, damping: number) {
    this.value = this.target = value
    const w = beats * Math.PI * 2
    this.stiffness = w * w
    this.friction = 2 * damping * w
  }

  /** time in seconds */
  step(dt: number): number {
    // short steps keep a stiff spring stable after a slow frame
    const steps = Math.max(1, Math.ceil(dt / 0.006))
    const h = dt / steps
    for (let n = 0; n < steps; n++) {
      this.velocity += ((this.target - this.value) * this.stiffness - this.velocity * this.friction) * h
      this.value += this.velocity * h
    }
    return this.value
  }

  set(value: number): void {
    this.value = this.target = value
    this.velocity = 0
  }
}

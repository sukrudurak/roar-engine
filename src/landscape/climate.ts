export type Weather = 'clear' | 'mist' | 'rain' | 'storm';
const presets = {
  clear: [0.25, 0.12, 0.18, 0, 0.35, 0, 1],
  mist: [0.16, 0.75, 0.95, 0, 0.16, 0, 0.47],
  rain: [1.8, 0.88, 0.62, 0.43, 1.12, 0.52, 0.68],
  storm: [3.6, 1, 0.85, 0.93, 2.2, 1, 0.43],
};
export class Climate {
  private values = presets.clear.slice();
  private from = this.values.slice();
  private elapsed = 0;
  private duration = 0;
  private target: Weather = 'clear';
  get weather() {
    return this.target;
  }
  get wind() {
    return this.values[0];
  }
  get clouds() {
    return this.values[1];
  }
  get haze() {
    return this.values[2];
  }
  get storm() {
    return this.values[3];
  }
  get waves() {
    return this.values[4];
  }
  get rain() {
    return this.values[5];
  }
  get visibility() {
    return this.values[6];
  }
  set(weather: Weather, seconds = 2) {
    if (!Object.prototype.hasOwnProperty.call(presets, weather) || !Number.isFinite(seconds) || seconds < 0)
      throw RangeError('Invalid weather transition');
    this.from = this.values.slice();
    this.target = weather;
    this.elapsed = 0;
    this.duration = seconds;
    if (!seconds) this.values = presets[weather].slice();
  }
  advance(dt: number) {
    if (!Number.isFinite(dt) || dt < 0) throw RangeError('Invalid elapsed time');
    if (this.elapsed >= this.duration) return;
    this.elapsed = Math.min(this.duration, this.elapsed + dt);
    const t = this.elapsed / this.duration,
      w = t * t * (3 - 2 * t);
    const end = presets[this.target];
    for (let i = 0; i < end.length; i++)
      this.values[i] = this.elapsed === this.duration ? end[i] : this.from[i] + w * (end[i] - this.from[i]);
  }
}

// Match the four local-space waves in the native WebGL water vertex shader.
// Rotating the plane through -90 degrees maps local y to world -z.
const waves = [
  [1, 0.3, 0.9, 1.3, 0.5],
  [-0.4, 1, 1.7, 1.9, 0.25],
  [0.7, -0.8, 3.1, 2.7, 0.12],
  [-1, -0.2, 5.3, 3.4, 0.06],
].map(([a, b, f, s, w]) => [(a * f) / Math.hypot(a, b), (-b * f) / Math.hypot(a, b), s, w]);
export function waveHeight(x: number, z: number, time: number, strength: number) {
  let h = 0;
  for (const [a, b, s, w] of waves) h += Math.sin(a * x + b * z + time * s) * w;
  return h * 0.12 * strength;
}

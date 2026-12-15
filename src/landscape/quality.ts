export type LandscapeQuality = 'low' | 'medium' | 'high' | 'auto';
const densities = [0.32, 0.66, 1];
const levels = ['low', 'medium', 'high'] as const;
export class LandscapeDetail {
  private level = 2;
  private mode: LandscapeQuality = 'auto';
  private elapsed = 0;
  private frames = 0;
  private streak = 0;
  constructor(mode: LandscapeQuality = 'auto') {
    this.set(mode);
  }
  get current() {
    return levels[this.level];
  }
  get density() {
    return densities[this.level];
  }
  set(mode: LandscapeQuality) {
    if (mode !== 'auto' && !levels.includes(mode)) throw RangeError('Invalid landscape quality');
    this.mode = mode;
    if (mode !== 'auto') this.level = levels.indexOf(mode);
    this.elapsed = this.frames = this.streak = 0;
  }
  /** Two slow windows lower detail. Four fast ones raise it. Ignore pauses. */
  sample(seconds: number) {
    if (this.mode !== 'auto' || !Number.isFinite(seconds) || seconds <= 0 || seconds > 0.25) return;
    this.frames++;
    this.elapsed += seconds;
    if (this.elapsed < 1) return;
    const fps = this.frames / this.elapsed;
    this.frames = this.elapsed = 0;
    this.streak = fps < 38 ? Math.min(0, this.streak) - 1 : fps > 54 ? Math.max(0, this.streak) + 1 : 0;
    if (this.streak <= -2 || this.streak >= 4) {
      this.level = Math.max(0, Math.min(2, this.level + Math.sign(this.streak)));
      this.streak = 0;
    }
  }
}

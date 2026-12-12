/**
 * Sprite sheets and frame animations. Downloaded the first time a game calls scene.spriteSheet().
 * @internal
 */
import { Assets, Rectangle, Sprite, Texture } from 'pixi.js';
import { Actor } from '../Actor';
import type { AnimatedActor, SheetAnimation, SheetOptions } from '../types2d';
import { parseFrames } from './frames';

interface Anim {
  frames: number[];
  fps: number;
  loop: boolean;
}

class SheetActor extends Actor implements AnimatedActor {
  onAnimationEnd?: (name: string) => void;
  private current = '';
  private time = 0;
  private index = 0;
  private playing = false;
  private loopNow = true;
  private speed = 1;

  constructor(private sprite: Sprite, private frames: Texture[], private anims: Map<string, Anim>, w: number, h: number) {
    super(sprite, w, h);
  }

  get animation() { return this.current; }
  get animations() { return [...this.anims.keys()]; }

  play(name: string, opts: { loop?: boolean; speed?: number; restart?: boolean } = {}): this {
    const a = this.anims.get(name);
    if (!a) {
      console.warn(`[Roar.js] No animation called "${name}". This sheet has: ${this.animations.join(', ') || 'none'}`);
      return this;
    }
    this.speed = opts.speed ?? 1;
    this.loopNow = opts.loop ?? a.loop;
    if (this.current === name && this.playing && !opts.restart) return this;
    this.current = name;
    this.time = 0;
    this.index = 0;
    this.playing = true;
    this.show(a.frames[0]);
    return this;
  }

  stop(): this {
    this.playing = false;
    return this;
  }

  showFrame(frame: number): this {
    this.playing = false;
    this.current = '';
    this.show(frame);
    return this;
  }

  /** @internal */
  override step(dt: number): void {
    super.step(dt);
    const a = this.anims.get(this.current);
    if (!this.playing || !a || !this.alive) return;
    this.time += dt * this.speed;
    const frameTime = 1 / Math.max(a.fps, 0.001);
    while (this.time >= frameTime) {
      this.time -= frameTime;
      this.index++;
      if (this.index >= a.frames.length) {
        if (this.loopNow) this.index = 0;
        else {
          this.index = a.frames.length - 1;
          this.playing = false;
          this.onAnimationEnd?.(this.current);
          break;
        }
      }
    }
    this.show(a.frames[this.index]);
  }

  private show(frame: number): void {
    const t = this.frames[frame];
    if (t && this.sprite.texture !== t) this.sprite.texture = t;
  }
}

export async function makeSheet(url: string, opts: SheetOptions, pixelArt: boolean): Promise<AnimatedActor> {
  const base: Texture = await Assets.load(url);
  if (pixelArt) base.source.scaleMode = 'nearest';
  const fw = opts.frameWidth, fh = opts.frameHeight;
  const margin = opts.margin ?? 0, spacing = opts.spacing ?? 0;
  const cols = Math.max(1, Math.floor((base.width - margin * 2 + spacing) / (fw + spacing)));
  const rows = Math.max(1, Math.floor((base.height - margin * 2 + spacing) / (fh + spacing)));
  const frames: Texture[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const frame = new Rectangle(margin + c * (fw + spacing), margin + r * (fh + spacing), fw, fh);
      frames.push(new Texture({ source: base.source, frame }));
    }
  }
  const fps = opts.fps ?? 10;
  const anims = new Map<string, Anim>();
  for (const [name, def] of Object.entries(opts.animations ?? {}) as [string, SheetAnimation][]) {
    if (typeof def === 'object' && !Array.isArray(def)) anims.set(name, { frames: parseFrames(def.frames), fps: def.fps ?? fps, loop: def.loop ?? true });
    else anims.set(name, { frames: parseFrames(def), fps, loop: true });
  }
  if (!anims.size) anims.set('all', { frames: frames.map((_, i) => i), fps, loop: true });

  const sprite = new Sprite(frames[0]);
  sprite.anchor.set(0.5);
  const scale = opts.scale ?? 1;
  sprite.scale.set(scale);
  return new SheetActor(sprite, frames, anims, fw * scale, fh * scale) as unknown as AnimatedActor;
}

/**
 * Roar Motion demo — timelines, eases, stagger, keyframes and paths.
 * Use the buttons to play, pause, reverse, slow down or scrub the big timeline.
 */
import { Game, Scene, Actor, type Timeline } from 'roar-engine';
import { animate, EASE_FAMILIES } from 'roar-engine/motion';

const W = 900;
const H = 640;
const MINT = 0x3ee6b0, GOLD = 0xffd23f, PINK = 0xff4d6d, DIM = 0x8a8aa8;

class MotionDemo extends Scene {
  main!: Timeline;

  create() {
    // ---------- 1. Title letters (stagger from the centre) ----------
    const word = 'ROAR MOTION';
    const letters = [...word].map((ch, i) =>
      this.text(W / 2 - (word.length - 1) * 19 + i * 38, 46, ch, { fontSize: 44, fontWeight: '900', fill: MINT }),
    );

    // ---------- 2. Ease race: one lane per ease family ----------
    this.text(30, 100, 'Eases — same time, different feel', { fontSize: 15, fill: DIM, align: 'left' });
    const balls = EASE_FAMILIES.map((name, i) => {
      const y = 128 + i * 24;
      this.text(30, y, `${name}.out`, { fontSize: 12, fill: DIM, align: 'left' });
      this.rect(560, y, 420, 2, 0x2a2a40);
      return this.circle(360, y, 8, i % 2 ? GOLD : MINT);
    });

    // ---------- 3. Stagger grid ----------
    this.text(30, 380, 'Stagger — a wave from the centre', { fontSize: 15, fill: DIM, align: 'left' });
    const grid: Actor[] = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) grid.push(this.rect(48 + c * 34, 420 + r * 34, 26, 26, 0x7b61ff, 6));

    // ---------- 4. Path with autoRotate ----------
    this.text(470, 380, 'Path — a smooth curve, facing forwards', { fontSize: 15, fill: DIM, align: 'left' });
    const pathPts = [{ x: 600, y: 420 }, { x: 720, y: 560 }, { x: 830, y: 430 }, { x: 760, y: 600 }, { x: 500, y: 590 }];
    [{ x: 490, y: 470 }, ...pathPts].forEach((p) => this.circle(p.x, p.y, 3, DIM));
    const rocket = this.rect(490, 470, 34, 14, PINK, 7);

    // ---------- 5. Keyframes ----------
    const box = this.rect(W - 60, 140, 40, 40, GOLD, 8);

    // ---------- The big timeline ----------
    const tl = this.timeline({ defaults: { duration: 0.6, ease: 'power2.out' } });
    tl.from(letters, { y: -60, alpha: 0, duration: 0.7, ease: 'back.out', stagger: { each: 0.05, from: 'center' } })
      .label('race')
      .to(grid, { scale: 0.3, alpha: 0.4, duration: 0.5, ease: 'sine.inOut', stagger: { amount: 1, from: 'center' } }, 'race+=0.3')
      .to(grid, { scale: 1, alpha: 1, duration: 0.5, ease: 'sine.inOut', stagger: { amount: 1, from: 'center' } }, '>-0.6')
      .to(rocket, { path: pathPts, duration: 3, ease: 'power1.inOut', autoRotate: true }, 'race')
      .to(box, { keyframes: [{ y: 300 }, { rotation: Math.PI }, { y: 140 }, { rotation: 0, scale: 1.3 }, { scale: 1 }], duration: 2.5 }, 'race+=0.5')
      .call(() => animate(document.getElementById('badge')!, { scale: 1.3, duration: 0.2, yoyo: true, repeat: 1 }), '>');

    // Each ball gets its own ease (this is what makes the race interesting).
    balls.forEach((b, i) => {
      b.x = 360;
      tl.to(b, { x: 760, duration: 2.2, ease: `${EASE_FAMILIES[i]}.out` as any }, 'race');
    });
    this.main = tl;

    // ---------- Buttons ----------
    const $ = (id: string) => document.getElementById(id)!;
    const scrub = $('scrub') as HTMLInputElement;
    $('play').onclick = () => { tl.timeScale(1); tl.play(); };
    $('pause').onclick = () => tl.pause();
    $('reverse').onclick = () => tl.reverse();
    $('restart').onclick = () => { tl.timeScale(1); tl.restart(); };
    $('slow').onclick = () => { tl.timeScale(0.25); tl.resume(); };
    scrub.oninput = () => { tl.pause(); tl.progress(Number(scrub.value)); };
    this.every(0.05, () => { if (document.activeElement !== scrub) scrub.value = String(tl.progress()); });

    // Web-page elements can be animated too (no game needed):
    animate(document.getElementById('badge')!, { y: 8, duration: 1, ease: 'sine.inOut', yoyo: true, repeat: -1 });
  }
}

const game = new Game({ width: W, height: H, background: '#14141f', parent: '#game' });
(window as any).roarGame = game;
game.start(MotionDemo);

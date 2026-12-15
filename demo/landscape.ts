import { Game3D, Scene3D } from 'roar-engine/3d';
import { createLandscape, type Landscape, type Weather, type LandscapeQuality } from '../src/landscape';

const stats = document.querySelector('output')!;
const detail = document.querySelector<HTMLSelectElement>('#detail')!;
const view = document.querySelector<HTMLSelectElement>('#view')!;
const buttons = document.querySelectorAll<HTMLButtonElement>('[data-weather]');
class Lake extends Scene3D {
  landscape?: Landscape;
  private floats: ((time: number) => void)[] = [];
  private elapsed = 0;
  async create() {
    const land = await createLandscape(this, { seed: 41, trees: 740, grass: 48000, snowLine: 7.8 });
    for (const [x, z] of [
      [3, 14],
      [-2, 6],
      [2, -3],
    ]) {
      const base = this.cylinder(x, 0, z, 0.32, 0.32, { color: '#f26323' });
      const stripe = this.cylinder(x, 0, z, 0.21, 0.24, { color: '#fff7dc' });
      const cap = this.cone(x, 0, z, 0.23, 0.31, { color: '#ff5428' });
      this.floats.push(() => {
        const y = land.waterAt(x, z);
        base.y = y + 0.06;
        stripe.y = y + 0.32;
        cap.y = y + 0.59;
      });
    }
    for (const button of buttons)
      button.onclick = () => {
        land.climate.set(button.dataset.weather as Weather, 1.8);
        for (const other of buttons) other.setAttribute('aria-pressed', String(button === other));
      };
    detail.onchange = () => land.quality.set(detail.value as LandscapeQuality);
    land.quality.set(detail.value as LandscapeQuality);
    this.landscape = land;
    this.update(0);
  }
  update(dt: number) {
    const land = this.landscape;
    if (!land) return;
    const time = this.game.time;
    const drift = Math.sin(time * 0.11);
    if (view.selectedIndex === 2) this.camera.moveTo(8, 39, 26).lookAt(0, 0, 0);
    else if (view.selectedIndex === 1) this.camera.moveTo(10, 2.7, 12 + drift).lookAt(-5, 0.5, -1);
    else this.camera.moveTo(5 + drift, 4.8, 24).lookAt(0, 2, -10);
    land.update(dt);
    for (const float of this.floats) float(time);
    this.elapsed += dt;
    if (this.elapsed >= 0.25 || dt === 0) {
      stats.textContent =
        land.quality.current +
        ' · ' +
        land.trees +
        ' trees · ' +
        land.blades.toLocaleString('en-GB') +
        ' blades · ' +
        land.depthAt(3, 14).toFixed(1) +
        ' m deep';
      this.elapsed = 0;
    }
  }
}
const game = new Game3D({ renderer: 'webgl', shadows: false });
Object.assign(window, { roarGame: game });
game.start(Lake).catch((error) => {
  stats.textContent = 'Unable to load the landscape';
  throw error;
});

import { Game3D, Scene3D } from 'roar-engine/3d';
import { exportWebM } from '../src/engine3d/movie';
import { gpuMotionPass } from '../src/engine3d/gpuMotion';
import {
  atmosphere,
  contactShadows,
  pipeline,
  depthOcclusion,
  velocityBlur,
  type Pixels,
} from '../src/engine3d/cinema';
import { motionPass } from '../src/engine3d/motion';
import { particleLayer, cameraTrack, recordCanvas, type ShotKey } from '../src/engine3d/cinema';

const el = (id: string) => document.getElementById(id)!;
const field = (id: string) => el(id) as HTMLInputElement;
const status = (msg: string) => (el('status').textContent = msg);
let keys: ShotKey[] = [
  { frame: 0, eye: [-6, 3, 7], target: [0, 1.4, 0], lens: 44 },
  { frame: 120, eye: [0, 1.6, 5], target: [0, 1.6, 0], lens: 42 },
  { frame: 240, eye: [5, 4, 6], target: [0, 1.3, 0], lens: 48 },
];
let track = cameraTrack(keys),
  time = 0,
  playing = false;
const game = new Game3D({ parent: '#stage', width: 1920, height: 1080, renderer: 'webgl' });
const names = ['x', 'y', 'z', 'tx', 'ty', 'tz', 'lens'];
function at(frame: number) {
  time = Math.max(0, Math.min(240, frame));
  const i = Math.round(time),
    p = track(i);
  field('frame').value = String(i);
  el('time').textContent = String(i).padStart(3, '0') + ' / 240 · 30 fps';
  [...p.eye, ...p.target, p.lens].forEach((x, j) => (field(names[j]).value = String(+x.toFixed(3))));
  field('cut').checked = !!keys.find((k) => k.frame === i)?.cut;
}
function play(value: boolean) {
  playing = value;
  el('play').textContent = playing ? 'Pause' : 'Play';
}
function seek(frame: number) {
  play(false);
  at(frame);
}
function edit() {
  const [x, y, z, u, v, w, lens] = names.map((n) => field(n).valueAsNumber);
  return {
    frame: Math.round(time),
    eye: [x, y, z],
    target: [u, v, w],
    lens,
    cut: field('cut').checked,
  } as ShotKey;
}
function change(list: ShotKey[]) {
  if (
    !Array.isArray(list) ||
    list.length > 241 ||
    list.some(
      (k) =>
        !k ||
        k.frame > 240 ||
        !Array.isArray(k.eye) ||
        !Array.isArray(k.target) ||
        k.eye.length !== 3 ||
        k.target.length !== 3 ||
        k.lens < 5 ||
        k.lens > 300 ||
        Math.hypot(...k.eye.map((v, i) => v - k.target[i])) < 0.001,
    )
  )
    throw Error('Invalid camera keys');
  track = cameraTrack(list);
  keys = list;
  el('keys').replaceChildren(
    ...keys.map((k) => {
      const b = document.createElement('button');
      b.textContent = (k.cut ? 'Cut ' : '◆ ') + k.frame;
      b.onclick = () => seek(k.frame);
      return b;
    }),
  );
  seek(time);
}
function download(name: string, blob: Blob) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
}
let active: Scene3D;
class SetScene extends Scene3D {
  create() {
    active = this;
    this.sky('#172633');
    this.skyLight('#bfd2ff', '#574a70', 1);
    this.sun(-5, 8, 3, { strength: 1.9 });
    this.areaLight(3, 4, 3, 2, 2, { strength: 12, color: '#ffc896' });
    this.ground(60, { color: '#1d2b39', rough: 0.4 });
    this.cylinder(0, 0.35, 0, 1.6, 0.7, { color: '#384761', metal: 0.5, rough: 0.26 });
    this.cylinder(0, 0.71, 0, 1.58, 0.025, { color: '#f5b373' });
    this.knot(0, 1.93, 0, 0.78, 0.21, { color: '#ff803b', metal: 0.48, rough: 0.23 });
    for (let i = -9; i <= 9; i++)
      this.cylinder(i * 0.86, 1, -3.5, 0.26, 3 + Math.cos(i * 0.8), { color: '#456880', metal: 0.2 });
  }
  update(dt: number) {
    if (playing) {
      at(time + dt * 30);
      if (time >= 240) {
        play(false);
        session?.stop();
      }
    }
    const p = playing ? track(time) : edit();
    if (![...p.eye, ...p.target, p.lens].every(Number.isFinite) || p.lens < 5 || p.lens > 300) return;
    this.camera.moveTo(...p.eye).lookAt(...p.target);
    this.camera.lens(p.lens);
  }
}
let session: ReturnType<typeof recordCanvas> | undefined;
el('record').onclick = () => {
  if (session) {
    session.stop();
    return;
  }
  try {
    seek(0);
    session = recordCanvas(game.canvas);
    play(true);
    el('record').textContent = 'Stop recording';
    session.result
      .then((blob) => download('roar-shot.' + (blob.type.includes('mp4') ? 'mp4' : 'webm'), blob))
      .catch((e) => status(String(e)))
      .finally(() => {
        session = undefined;
        el('record').textContent = 'Record video';
      });
  } catch (e) {
    status(String(e));
  }
};
el('play').onclick = () => {
  if (time >= 240) at(0);
  play(!playing);
};
el('back').onclick = () => seek(Math.round(time) - 1);
el('next').onclick = () => seek(Math.round(time) + 1);
field('frame').oninput = () => seek(field('frame').valueAsNumber);
el('key').onclick = () => {
  try {
    const k = edit();
    change([...keys.filter((p) => p.frame !== k.frame), k].sort((a, b) => a.frame - b.frame));
    status('Saved frame ' + k.frame);
  } catch (e) {
    status(String(e));
  }
};
el('remove').onclick = () => {
  if (keys.length > 1) change(keys.filter((k) => k.frame !== Math.round(time)));
};
el('save').onclick = () => download('roar-camera.json', new Blob([JSON.stringify(keys)]));
el('load').onclick = () => field('file').click();
field('file').onchange = async () => {
  try {
    const f = field('file').files?.[0];
    if (!f || f.size > 100000) throw Error('Choose a camera track under 100 KB');
    change(JSON.parse(await f.text()));
  } catch (e) {
    status(String(e));
  }
};
function needsDepth() {
  return field('motion').checked || field('contacts').checked || field('volume').value;
}
function depthEffects(frame: Pixels, depth: Float32Array, velocity: Float32Array, seconds: number) {
  const volume = field('volume').value as Parameters<typeof atmosphere>[0];
  const passes = [];
  if (field('motion').checked) passes.push(depthOcclusion(depth), velocityBlur(velocity));
  if (field('contacts').checked) {
    const view = active.camera.cam.view;
    const direction = (i: number) => -5 * view[i] + 8 * view[4 + i] + 3 * view[8 + i];
    passes.push(contactShadows(depth, [direction(0), direction(1), -direction(2)], active.camera.cam.fov));
  }
  if (volume) passes.push(atmosphere(volume, depth));
  return pipeline(...passes)(frame, seconds);
}
let exporting: AbortController | undefined;
el('exportMovie').onclick = async () => {
  if (exporting) {
    exporting.abort();
    return;
  }
  if (session || !active) {
    status('Wait for the stage or recording to finish.');
    return;
  }
  const start = field('fromFrame').valueAsNumber,
    end = field('toFrame').valueAsNumber;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 240 || end < start) {
    status('Choose an inclusive range between 0 and 240.');
    return;
  }
  const before = time;
  const controller = (exporting = new AbortController());
  const controls = Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>(
      'button,input,select',
    ),
  ).filter((x) => x.id !== 'exportMovie' && !x.disabled);
  controls.forEach((x) => (x.disabled = true));
  el('exportMovie').textContent = 'Cancel export';
  const canvas = document.createElement('canvas');
  canvas.width = Number(field('movieWidth').value);
  canvas.height = (canvas.width * 9) / 16;
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const kind = field('overlay').value as Parameters<typeof particleLayer>[0];
  const particles = kind ? particleLayer(kind) : undefined;
  let motion: Awaited<ReturnType<typeof gpuMotionPass>> | undefined;
  try {
    if (needsDepth()) motion = await gpuMotionPass(game.renderer, width, height);
    const blob = await exportWebM(
      canvas,
      end - start + 1,
      30,
      async (index) => {
        const frame = start + index;
        seek(frame);
        status('Rendering frame ' + frame + ' of ' + end);
        await new Promise<void>((resolve, reject) => {
          const read = () => {
            game.afterRender.delete(read);
            try {
              ctx.drawImage(game.canvas, 0, 0, width, height);
              resolve();
            } catch (e) {
              reject(e);
            }
          };
          game.afterRender.add(read);
        });
        let pixels: Pixels = ctx.getImageData(0, 0, width, height);
        if (motion) {
          if (keys.some((k) => k.frame === frame && k.cut)) motion.reset();
          const { depth, velocity } = await motion.capture(active);
          pixels = depthEffects(pixels, depth, velocity, frame / 30);
        }
        if (particles) pixels = particles(pixels, frame / 30);
        ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), width, height), 0, 0);
      },
      controller.signal,
    );
    download('roar-effects.webm', blob);
    status('Exported ' + (end - start + 1) + ' frames at 30 fps.');
  } catch (e) {
    status(controller.signal.aborted ? 'Export cancelled' : String(e));
  } finally {
    motion?.dispose();
    seek(before);
    exporting = undefined;
    controls.forEach((x) => (x.disabled = false));
    el('exportMovie').textContent = 'Export with effects';
  }
};

function snapshot(save: boolean) {
  const grab = () => {
    game.afterRender.delete(grab);
    let canvas = game.canvas;
    const effect = field('overlay').value as Parameters<typeof particleLayer>[0];
    if (effect || needsDepth()) {
      const { width, height } = canvas;
      const copy = document.createElement('canvas');
      copy.width = width;
      copy.height = height;
      const ctx = copy.getContext('2d')!;
      ctx.drawImage(canvas, 0, 0);
      let frame: import('../src/engine3d/cinema').Pixels = ctx.getImageData(0, 0, width, height);
      if (needsDepth()) {
        const pass = motionPass(width, height);
        const now = playing ? track(time) : edit();
        const previous = track(Math.max(0, time - 1));
        if (time >= 1 && !keys.some((k) => k.cut && k.frame > time - 1 && k.frame <= time)) {
          try {
            active.camera
              .moveTo(...previous.eye)
              .lookAt(...previous.target)
              .lens(previous.lens);
            pass.capture(active);
          } finally {
            active.camera
              .moveTo(...now.eye)
              .lookAt(...now.target)
              .lens(now.lens);
          }
        }
        const { depth, velocity } = pass.capture(active);
        frame = depthEffects(frame, depth, velocity, time / 30);
      }
      if (effect) frame = particleLayer(effect)(frame, time / 30);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.data), width, height), 0, 0);
      canvas = copy;
    }
    if (save)
      canvas.toBlob((b) => {
        if (b) download('roar-shot.png', b);
      });
    else {
      const img = el('reference') as HTMLImageElement;
      img.src = canvas.toDataURL();
      img.hidden = false;
    }
  };
  game.afterRender.add(grab);
}
el('keep').onclick = () => snapshot(false);
el('still').onclick = () => snapshot(true);
change(keys);
game.start(SetScene).catch((e) => status(String(e)));

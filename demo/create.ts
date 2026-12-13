/**
 * Roar Create: a picture of a character in a T-pose → a 3D model (TRELLIS.2 on Hugging Face, called from this
 * browser) → rigged by Roar Rig on the user's own computer → back here, playing Idle, Walk and Wave.
 * The picture goes straight from this page to Hugging Face; a token, if given, stays in this page's memory only.
 */
import { Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';
import { downloadHeaders } from './hfauth';

/** The 3D makers. TRELLIS (Hugging Face's community copy) asks for 2 minutes of GPU, so free turns work;
 *  TRELLIS.2 asks for 6, which Hugging Face only allows PRO accounts. */
const MAKERS = {
  trellis: { space: 'trellis-community/TRELLIS', page: 'https://huggingface.co/spaces/trellis-community/TRELLIS' },
  trellis2: { space: 'microsoft/TRELLIS.2', page: 'https://huggingface.co/spaces/microsoft/TRELLIS.2' },
};
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let picture: Blob | null = null;
let modelBlob: Blob | null = null;
let lastUrl = '';

/** The 3D view: a stage that shows whichever model is loaded, standing on the floor and about 1.8 m tall. */
class Stage extends Scene3D {
  shown: Actor3D | null = null;
  async create() {
    this.sky('#1a1d2b');
    this.ground(30, { color: '#2a2e40' });
    this.skyLight('#cfe3ff', '#2a2e40', 0.8);
    this.sun(4, 8, 6, { strength: 2.2 });
    this.camera.moveTo(0.6, 1.5, 4.2).lookAt(0, 0.95, 0);
    this.orbit({ x: 0, y: 0.95, z: 0 });
  }

  /** Show a model file; `fit` scales it to 1.8 m (a rigged model already has its size). */
  async show(file: Blob, fit: boolean): Promise<Actor3D> {
    this.shown?.destroy();
    const url = URL.createObjectURL(file);
    try {
      const a = await this.model(`${url}#model.glb`, 0, 0, 0);
      if (fit) a.ry = facing(a);
      const b = measure(a);
      if (fit && b.h > 0) a.scale = 1.8 / b.h;
      const s = a.scale;
      a.x = -((b.min[0] + b.max[0]) / 2) * s;
      a.z = -((b.min[2] + b.max[2]) / 2) * s;
      a.y = -b.min[1] * s;
      this.shown = a;
      return a;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** The model's points in the world (as loaded). */
function points(a: Actor3D): number[][] {
  const out: number[][] = [];
  type N = { children: N[]; geometry?: { position: Float32Array }; worldMatrix: Float32Array };
  const root = a.obj as unknown as N & { updateWorld(): void };
  root.updateWorld();
  const visit = (n: N) => {
    const p = n.geometry?.position, m = n.worldMatrix;
    if (p) for (let i = 0; i < p.length; i += 3) {
      const v = [p[i], p[i + 1], p[i + 2]];
      out.push([0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]));
    }
    n.children.forEach(visit);
  };
  visit(root);
  return out;
}

/**
 * How far to turn a model so it faces the front (+Z), arms out along X — the same test as Roar Rig:
 * arms out make the widest direction, and toes reach further forward than heels.
 */
function facing(a: Actor3D): number {
  let p = points(a);
  if (!p.length) return 0;
  const span = (k: number) => Math.max(...p.map((v) => v[k])) - Math.min(...p.map((v) => v[k]));
  let turn = 0;
  if (span(2) > span(0) * 1.15) { turn = 90; p = p.map(([x, y, z]) => [z, y, -x]); }
  const lo = Math.min(...p.map((v) => v[1])), H = Math.max(...p.map((v) => v[1])) - lo;
  const shin = p.filter((v) => Math.abs(v[1] - (lo + 0.15 * H)) < 0.02 * H).map((v) => v[2]).sort((x, y) => x - y);
  const feet = p.filter((v) => v[1] < lo + 0.05 * H).map((v) => v[2]);
  if (shin.length && feet.length) {
    const mid = shin[shin.length >> 1];
    if (mid - Math.min(...feet) > (Math.max(...feet) - mid) * 1.3) turn += 180;   // toes point back
  }
  return turn;
}

/** The model's box, from its points (before any scaling). */
function measure(a: Actor3D) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  type N = { children: N[]; geometry?: { position: Float32Array }; worldMatrix: Float32Array; updateWorld?: () => void };
  const root = a.obj as unknown as N & { updateWorld(): void };
  root.updateWorld();
  const visit = (n: N) => {
    const p = n.geometry?.position, m = n.worldMatrix;
    if (p) for (let i = 0; i < p.length; i += 3) {
      const v = [p[i], p[i + 1], p[i + 2]];
      for (let k = 0; k < 3; k++) {
        const w = m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k];
        min[k] = Math.min(min[k], w); max[k] = Math.max(max[k], w);
      }
    }
    n.children.forEach(visit);
  };
  visit(root);
  const s = a.scale || 1;
  for (let k = 0; k < 3; k++) { min[k] /= s; max[k] /= s; }
  return { min, max, h: max[1] - min[1] };
}

function status(text: string, kind: '' | 'ok' | 'err' = '') {
  const el = $('status');
  el.textContent = text;
  el.className = `status ${kind}`;
}
const done = (step: number) => $(`h${step}`).classList.add('done');

/** Explain the usual problems in plain words. */
function friendly(e: unknown): string {
  const msg = String((e as { message?: string })?.message ?? e);
  if (/duration.*larger than the maximum/i.test(msg)) return 'TRELLIS.2 needs more GPU time than Hugging Face gives free accounts (it is for PRO accounts). Choose TRELLIS (free) above.';
  if (/quota|runs limit|exceeded/i.test(msg)) return 'The free turns on Hugging Face are used up for now (they come back after a day).\nPaste your own free Hugging Face token (above) for more, or make the model on the TRELLIS page and open the .glb here.';
  if (/401|token/i.test(msg)) return 'Hugging Face did not accept that token. Check it starts with hf_ and is a "read" token.';
  if (/sleep|starting|503|queue/i.test(msg)) return 'TRELLIS.2 is waking up or busy. Wait a minute and try again.';
  return `Something went wrong: ${msg}`;
}

const stage = new Stage();
const game = new Game3D({ parent: document.body });
(window as unknown as { roarGame: Game3D }).roarGame = game;
void game.start(stage);

// ---- Step 1: the picture ----
function usePicture(blob: Blob) {
  picture = blob;
  const img = $<HTMLImageElement>('thumb');
  if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src); // free the previous picture
  img.src = URL.createObjectURL(blob);
  img.hidden = false;
  img.style.display = 'block';
  ($('make') as HTMLButtonElement).disabled = false;
  done(1);
}
$<HTMLInputElement>('pic').onchange = (ev) => {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (f) usePicture(f);
};
$('sample').onclick = async () => usePicture(await (await fetch('./models/create/sample-t-pose.png')).blob());

// ---- Step 2: TRELLIS.2 ----
$('make').onclick = async () => {
  if (!picture) return;
  const btn = $<HTMLButtonElement>('make');
  btn.disabled = true;
  const t0 = performance.now();
  let stage2 = 'Connecting to TRELLIS.2…';
  const tick = setInterval(() => status(`${stage2}  ${Math.round((performance.now() - t0) / 1000)} s`), 1000);
  status(stage2);
  try {
    const { Client, handle_file } = await import('@gradio/client');   // downloaded only when used
    const token = $<HTMLInputElement>('token').value.trim();
    const maker = $<HTMLSelectElement>('maker').value as keyof typeof MAKERS;
    const detailed = $<HTMLSelectElement>('detail').value === 'detailed';
    const app = await Client.connect(MAKERS[maker].space, token.startsWith('hf_') ? { token: token as `hf_${string}` } : {});
    await app.predict('/start_session', []).catch(() => undefined);
    stage2 = 'Getting the picture ready…';
    const pre = await app.predict('/preprocess_image', [handle_file(picture)]);
    const ready = (pre.data as unknown[])[0];
    stage2 = 'Making the 3D model (usually under a minute)…';
    let file: { url?: string } | undefined;
    if (maker === 'trellis') {
      const out = await app.predict('/generate_and_extract_glb', [
        ready, [], 0,
        7.5, 12,               // shape
        3.0, 12,               // detail and colours
        'stochastic',
        detailed ? 0.9 : 0.95, // how much to simplify: more for games
        detailed ? 2048 : 1024,
      ]);
      file = (out.data as { url?: string }[])[1];   // [turntable video, model, model to download]
    } else {
      const out = await app.predict('/generate_glb', [
        ready, 0, detailed ? '1024' : '512',
        7.5, 0.7, 12, 5.0,     // shape outline
        7.5, 0.5, 12, 3.0,     // shape detail
        1.0, 0.0, 12, 3.0,     // colours
        100000,                // fewest triangles TRELLIS.2 allows
        detailed ? 2048 : 1024,
      ]);
      file = (out.data as { url?: string }[])[0];
    }
    if (!file?.url) throw new Error('TRELLIS.2 gave no model back.');
    lastUrl = file.url;
    stage2 = 'Downloading the model…';
    const r = await fetch(file.url, { headers: downloadHeaders(file.url, token) });
    if (!r.ok) throw new Error(`download ${r.status}`);
    await gotModel(await r.blob());
    clearInterval(tick);
    status(`Done in ${Math.round((performance.now() - t0) / 1000)} s.`, 'ok');
  } catch (e) {
    clearInterval(tick);
    console.warn('[Roar Create]', e);
    status(friendly(e), 'err');
  } finally {
    btn.disabled = false;
  }
};

async function gotModel(blob: Blob) {
  modelBlob = blob;
  await stage.show(blob, true);
  ($('download') as HTMLButtonElement).disabled = false;
  done(2);
  $('anims').replaceChildren();
}
$<HTMLInputElement>('glbIn').onchange = async (ev) => {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (f) { await gotModel(f); status(`Opened ${f.name}.`, 'ok'); }
};

// ---- Step 3: download for Roar Rig ----
$('download').onclick = () => {
  if (!modelBlob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(modelBlob);
  a.download = 'character.glb';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  done(3);
};

// ---- Step 4: the rigged model, playing ----
async function gotRigged(file: Blob) {
  const hero = await stage.show(file, false);
  const box = $('anims');
  box.replaceChildren();
  const names = ['Idle', 'Walk', 'Wave'];
  const buttons: HTMLButtonElement[] = [];
  for (const n of names) {
    const b = document.createElement('button');
    b.textContent = n;
    b.onclick = () => { hero.play(n, { fade: 0.25 }); buttons.forEach((x) => x.classList.toggle('on', x === b)); };
    buttons.push(b);
    box.appendChild(b);
  }
  let bones = false;
  const sk = document.createElement('button');
  sk.textContent = 'Show bones';
  sk.onclick = () => { bones = !bones; sk.classList.toggle('on', bones); void hero.showSkeleton(bones); };
  box.appendChild(sk);
  try { hero.play('Idle'); buttons[0].classList.add('on'); } catch { /* not rigged by Roar Rig */ }
  done(3); done(4); done(5);
}
$<HTMLInputElement>('rigIn').onchange = async (ev) => {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (f) await gotRigged(f);
};

// Dropping a file anywhere: a rigged model goes to step 4, any other .glb to step 2.
const drop = $('drop');
addEventListener('dragover', (e) => { e.preventDefault(); drop.style.display = 'grid'; });
addEventListener('dragleave', (e) => { if (e.target === drop) drop.style.display = 'none'; });
addEventListener('drop', async (e) => {
  e.preventDefault();
  drop.style.display = 'none';
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  if (/\.glb$/i.test(f.name)) await (/rigged/i.test(f.name) ? gotRigged(f) : gotModel(f));
  else if (f.type.startsWith('image/')) usePicture(f);
});

// For tests: the page's steps from code.
(window as unknown as { roarCreate: object }).roarCreate = { gotModel, gotRigged, usePicture, get lastUrl() { return lastUrl; } };

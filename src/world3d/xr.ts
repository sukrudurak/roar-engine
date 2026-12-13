/**
 * VR: an "Enter VR" button that runs the game in a VR headset (WebXR), for example in the browser of a
 * Meta Quest. The player stands where the game's camera is and looks around by turning their head.
 * Downloaded the first time a game calls scene.vr().
 * @internal
 */
import { mat4 } from '../engine3d/math';
import { Camera } from '../engine3d/scene';
import type { Game3D } from './Game3D';

/* Minimal WebXR types (the browser has them; TypeScript's library may not). */
interface XRView {
  eye: string;
  projectionMatrix: Float32Array;
  transform: { matrix: Float32Array };
}
interface XRViewport {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface XRLayer {
  framebuffer: WebGLFramebuffer | null;
  getViewport(v: XRView): XRViewport;
}
interface XRFrame {
  getViewerPose(space: unknown): { views: XRView[] } | null;
}
interface XRSessionLike extends EventTarget {
  renderState: { baseLayer?: XRLayer };
  updateRenderState(s: { baseLayer: XRLayer }): void;
  requestReferenceSpace(kind: string): Promise<unknown>;
  requestAnimationFrame(cb: (t: number, f: XRFrame) => void): number;
  end(): Promise<void>;
}
type XRSystemLike = {
  isSessionSupported(mode: string): Promise<boolean>;
  requestSession(mode: string, opts?: object): Promise<XRSessionLike>;
};

const xr = () => (navigator as Navigator & { xr?: XRSystemLike }).xr;

export async function vrSupported(): Promise<boolean> {
  try {
    return !!(await xr()?.isSessionSupported('immersive-vr'));
  } catch {
    return false;
  }
}

/** Put an "Enter VR" button on the game. It says so when this device has no VR. */
export async function addVRButton(
  game: Game3D,
  parent: HTMLElement,
  signal?: AbortSignal,
): Promise<HTMLButtonElement> {
  const btn = document.createElement('button');
  Object.assign(btn.style, {
    position: 'absolute',
    right: '16px',
    bottom: '16px',
    zIndex: '3',
    pointerEvents: 'auto',
    padding: '10px 16px',
    border: '1px solid #fff8',
    borderRadius: '10px',
    background: '#14141fcc',
    color: '#fff',
    font: '600 14px system-ui, sans-serif',
    cursor: 'pointer',
  });
  const ok = await vrSupported();
  btn.textContent = ok ? 'Enter VR' : 'VR not available here';
  btn.disabled = !ok;
  if (!ok)
    btn.title = 'Open this game in the browser of a VR headset (for example a Meta Quest) to play it in VR.';
  let session: XRSessionLike | null = null;
  if (signal?.aborted) return btn;
  signal?.addEventListener(
    'abort',
    () => {
      btn.remove();
      btn.onclick = null;
    },
    { once: true },
  );
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      if (session) {
        await session.end();
        return;
      }
      session = await startVR(
        game,
        () => {
          session = null;
          btn.textContent = 'Enter VR';
        },
        signal,
      );
      if (session) btn.textContent = 'Exit VR';
    } catch {
      btn.title = 'VR could not start or stop. Check headset permissions and try again.';
    } finally {
      btn.disabled = false;
    }
  };
  parent.appendChild(btn);
  return btn;
}

/** Start a VR session: the headset now drives the frames; each eye is drawn from where the head is. */
export async function startVR(
  game: Game3D,
  onEnd: () => void,
  signal?: AbortSignal,
): Promise<XRSessionLike | null> {
  const sys = xr();
  if (!sys || signal?.aborted || game.isDestroyed || game.xrActive) return null;
  const session = await sys.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
  let ended = false,
    active = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    signal?.removeEventListener('abort', close);
    session.removeEventListener('end', finish);
    if (active) {
      game.xrActive = false;
      r.target = null;
      onEnd();
    }
  };
  const close = () => {
    if (ended) return;
    finish();
    void session.end().catch(() => {});
  };
  if (game.isDestroyed || signal?.aborted) {
    close();
    return null;
  }
  const r = game.renderer;
  session.addEventListener('end', finish);
  signal?.addEventListener('abort', close, { once: true });
  try {
    const gl = r.gl as WebGL2RenderingContext & { makeXRCompatible?: () => Promise<void> };
    await gl.makeXRCompatible?.();
    if (ended) return null;
    const Layer = (
      window as unknown as { XRWebGLLayer: new (s: XRSessionLike, g: WebGL2RenderingContext) => XRLayer }
    ).XRWebGLLayer;
    session.updateRenderState({ baseLayer: new Layer(session, gl) });
    // 'local-floor' measures from the floor (the head is about 1.6 m up); 'local' starts at the head.
    let floor = true;
    const space = await session.requestReferenceSpace('local-floor').catch(() => {
      floor = false;
      return session.requestReferenceSpace('local');
    });
    if (ended || game.isDestroyed || game.xrActive) {
      close();
      return null;
    }
    const eye = new Camera();
    eye.manual = true;

    active = game.xrActive = true;
    const onFrame = (t: number, frame: XRFrame) => {
      if (ended || !game.xrActive) return;
      session.requestAnimationFrame(onFrame);
      const pose = frame.getViewerPose(space);
      const layer = session.renderState.baseLayer;
      if (!pose || !layer) return;
      game.step(t, (scene) => {
        const rig = scene.camera.cam;
        rig.updateWorld();
        // Stand where the game camera is (its position, not its tilt).
        const base = mat4.create();
        base[12] = rig.worldMatrix[12];
        base[13] = rig.worldMatrix[13] - (floor ? 1.6 : 0);
        base[14] = rig.worldMatrix[14];
        try {
          for (const view of pose.views) {
            const vp = layer.getViewport(view);
            mat4.multiply(eye.worldMatrix, base, view.transform.matrix);
            mat4.invert(eye.view, eye.worldMatrix);
            eye.projection.set(view.projectionMatrix);
            eye.near = rig.near;
            eye.far = rig.far;
            r.target = { fbo: layer.framebuffer, x: vp.x, y: vp.y, w: vp.width, h: vp.height };
            r.render(scene.world, eye);
          }
        } finally {
          r.target = null;
        }
      });
    };
    session.requestAnimationFrame(onFrame);
    return session;
  } catch (error) {
    close();
    throw error;
  }
}

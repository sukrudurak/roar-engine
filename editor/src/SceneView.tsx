/**
 * The scene view: see the level, click to select, drag to move, pull the corner handle to resize,
 * scroll to zoom, drag with the right mouse button (or Space) to look around.
 */
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_TILE_COLORS, type ProjectAsset, type ProjectObject, type ProjectTiles } from 'roar-engine';
import { makeObject, uniqueName, type Editor } from './store';
import { importFiles } from './assets';

interface View { x: number; y: number; zoom: number }

/** Names of the ready tile kinds. */
export const TILE_NAMES: Record<string, string> = { '#': 'Ground', '=': 'Brick', '~': 'Water', '^': 'Spikes' };
const MAX_COLS = 400, MAX_ROWS = 200;

/** Put one character in the tile rows (the rows grow as needed; '.' is empty). */
export function paintTile(t: ProjectTiles, col: number, row: number, ch: string): boolean {
  if (col < 0 || row < 0 || col >= MAX_COLS || row >= MAX_ROWS) return false;
  while (t.rows.length <= row) t.rows.push('');
  const r = t.rows[row].padEnd(col + 1, '.');
  if (r[col] === ch) return false;
  t.rows[row] = (r.slice(0, col) + ch + r.slice(col + 1)).replace(/\.+$/, '');
  while (t.rows.length && !t.rows[t.rows.length - 1]) t.rows.pop();
  return true;
}

const images = new Map<string, HTMLImageElement>();
function image(url: string, onLoad: () => void): HTMLImageElement | null {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.onload = onLoad;
    img.src = url;
    images.set(url, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

/** Size of an object before scale (width, height). */
export function sizeOf(o: ProjectObject, assets: ProjectAsset[], ctx?: CanvasRenderingContext2D): { w: number; h: number } {
  if (o.kind === 'rect') return { w: o.width ?? 64, h: o.height ?? 64 };
  if (o.kind === 'circle') return { w: (o.radius ?? 32) * 2, h: (o.radius ?? 32) * 2 };
  if (o.kind === 'text') {
    const fs = o.fontSize ?? 32;
    let w = (o.text ?? '').length * fs * 0.55;
    if (ctx) {
      ctx.font = `bold ${fs}px system-ui, sans-serif`;
      w = ctx.measureText(o.text ?? '').width;
    }
    return { w: Math.max(w, 8), h: fs * 1.2 };
  }
  const a = assets.find((x) => x.id === o.asset);
  if (a?.frameWidth && a.frameHeight) return { w: a.frameWidth, h: a.frameHeight };
  const img = a ? images.get(a.url) : undefined;
  return img?.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : { w: 64, h: 64 };
}

/** First frame of a sprite sheet animation. */
function firstFrame(a: ProjectAsset, anim?: string): number {
  const spec = (anim && a.animations?.[anim]) || Object.values(a.animations ?? {})[0];
  if (!spec) return 0;
  const m = /^\s*(\d+)/.exec(spec);
  return m ? Number(m[1]) : 0;
}

export function SceneView({ ed }: { ed: Editor }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 0 });
  const [tick, setTick] = useState(0);
  const [snap, setSnap] = useState(true);
  const [paint, setPaint] = useState<string | null>(null);
  const stroke = useRef(0);
  const drag = useRef<{ mode: 'move' | 'resize' | 'pan' | 'paint'; id?: string; sx: number; sy: number; ox: number; oy: number; start: ProjectObject } | null>(null);
  const space = useRef(false);
  const project = ed.project!;
  const scene = ed.scene!;
  const game = project.game;

  // Fit the game area on screen the first time, and again when a game of another size is opened (before, a new
  // project kept the zoom of the first one, so it could be off-centre and too small or too big).
  const fittedFor = useRef('');
  useEffect(() => {
    const el = wrapRef.current;
    const size = `${game.width}x${game.height}`;
    if (!el || (view.zoom && fittedFor.current === size)) return;
    fittedFor.current = size;
    const z = Math.min((el.clientWidth - 80) / game.width, (el.clientHeight - 80) / game.height, 1);
    setView({ zoom: z, x: (el.clientWidth - game.width * z) / 2, y: (el.clientHeight - game.height * z) / 2 });
  }, [view.zoom, game.width, game.height]);

  // Keep the canvas the size of its box.
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setTick((t) => t + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toWorld = (cx: number, cy: number) => ({ x: (cx - view.x) / view.zoom, y: (cy - view.y) / view.zoom });

  // Draw.
  useEffect(() => {
    const c = canvasRef.current, el = wrapRef.current;
    if (!c || !el || !view.zoom) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = el.clientWidth, H = el.clientHeight;
    if (c.width !== W * dpr || c.height !== H * dpr) {
      c.width = W * dpr;
      c.height = H * dpr;
      c.style.width = `${W}px`;
      c.style.height = `${H}px`;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#101019';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.scale(view.zoom, view.zoom);

    // The game screen.
    ctx.fillStyle = scene.background || game.background;
    ctx.fillRect(0, 0, game.width, game.height);
    // Grid.
    const step = 32;
    ctx.lineWidth = 1 / view.zoom;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    const wx0 = Math.floor(toWorld(0, 0).x / step) * step, wy0 = Math.floor(toWorld(0, 0).y / step) * step;
    const wx1 = toWorld(W, H).x, wy1 = toWorld(W, H).y;
    ctx.beginPath();
    for (let x = wx0; x < wx1; x += step) { ctx.moveTo(x, wy0); ctx.lineTo(x, wy1); }
    for (let y = wy0; y < wy1; y += step) { ctx.moveTo(wx0, y); ctx.lineTo(wx1, y); }
    ctx.stroke();
    // The tile map, behind the objects.
    const t = scene.tiles;
    if (t) {
      const ts = t.size ?? 32;
      const colours = t.colors ?? DEFAULT_TILE_COLORS;
      const sheetUrl = t.tileset ? project.assets.find((a) => a.id === t.tileset)?.url : undefined;
      const sheet = sheetUrl ? image(sheetUrl, () => setTick((n) => n + 1)) : null;
      const per = sheet ? Math.max(1, Math.floor(sheet.naturalWidth / ts)) : 1;
      t.rows.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
          const ch = row[c];
          if (ch === '.' || ch === ' ') continue;
          if (/[0-9]/.test(ch)) {
            const n = Number(ch);
            if (sheet) ctx.drawImage(sheet, (n % per) * ts, Math.floor(n / per) * ts, ts, ts, c * ts, r * ts, ts, ts);
            else { ctx.fillStyle = '#888'; ctx.fillRect(c * ts, r * ts, ts, ts); }
          } else if (colours[ch]) { ctx.fillStyle = colours[ch]; ctx.fillRect(c * ts, r * ts, ts, ts); }
        }
      });
      if (paint !== null) {
        ctx.lineWidth = 1 / view.zoom;
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        const x0 = Math.max(0, Math.floor(wx0 / ts) * ts), y0 = Math.max(0, Math.floor(wy0 / ts) * ts);
        ctx.beginPath();
        for (let x = x0; x < wx1; x += ts) { ctx.moveTo(x, y0); ctx.lineTo(x, wy1); }
        for (let y = y0; y < wy1; y += ts) { ctx.moveTo(x0, y); ctx.lineTo(wx1, y); }
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(246,86,2,0.9)';
    ctx.lineWidth = 2 / view.zoom;
    ctx.strokeRect(0, 0, game.width, game.height);

    for (const o of scene.objects) {
      if (o.visible === false) continue;
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.rotate(((o.rotation ?? 0) * Math.PI) / 180);
      const sc = o.scale ?? 1;
      ctx.scale(o.flipX ? -sc : sc, sc);
      ctx.globalAlpha = o.alpha ?? 1;
      const { w, h } = sizeOf(o, project.assets, ctx);
      if (o.kind === 'rect') {
        ctx.fillStyle = o.color ?? '#3ee6b0';
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, o.cornerRadius ?? 0);
        ctx.fill();
      } else if (o.kind === 'circle') {
        ctx.fillStyle = o.color ?? '#fe9c53';
        ctx.beginPath();
        ctx.arc(0, 0, w / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (o.kind === 'text') {
        ctx.fillStyle = o.color ?? '#ffffff';
        ctx.font = `bold ${o.fontSize ?? 32}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(o.text ?? '', 0, 0);
      } else {
        const a = project.assets.find((x) => x.id === o.asset);
        const img = a ? image(a.url, () => setTick((t) => t + 1)) : null;
        if (a && img) {
          ctx.imageSmoothingEnabled = !game.pixelArt;
          if (a.frameWidth && a.frameHeight) {
            const cols = Math.max(1, Math.floor(img.naturalWidth / a.frameWidth));
            const f = firstFrame(a, o.animation);
            ctx.drawImage(img, (f % cols) * a.frameWidth, Math.floor(f / cols) * a.frameHeight, a.frameWidth, a.frameHeight, -w / 2, -h / 2, w, h);
          } else ctx.drawImage(img, -w / 2, -h / 2, w, h);
        } else {
          ctx.strokeStyle = '#ffffff66';
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(-w / 2, -h / 2, w, h);
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }

    // Selection outline and resize handle.
    const sel = ed.object;
    if (sel) {
      const { w, h } = sizeOf(sel, project.assets, ctx);
      const sc = sel.scale ?? 1;
      ctx.save();
      ctx.translate(sel.x, sel.y);
      ctx.rotate(((sel.rotation ?? 0) * Math.PI) / 180);
      ctx.strokeStyle = '#3ee6b0';
      ctx.lineWidth = 2 / view.zoom;
      ctx.strokeRect((-w / 2) * sc - 3 / view.zoom, (-h / 2) * sc - 3 / view.zoom, w * sc + 6 / view.zoom, h * sc + 6 / view.zoom);
      const hs = 10 / view.zoom;
      ctx.fillStyle = '#3ee6b0';
      ctx.fillRect((w / 2) * sc - hs / 2 + 3 / view.zoom, (h / 2) * sc - hs / 2 + 3 / view.zoom, hs, hs);
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = '#ffffff99';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`${Math.round(view.zoom * 100)}%  ·  game ${game.width}×${game.height}`, 10, H - 10);
  }, [project, scene, ed.object, view, tick, paint]);

  /** Which object is under a point (top-most first). */
  const hit = (wx: number, wy: number): ProjectObject | null => {
    const ctx = canvasRef.current?.getContext('2d') ?? undefined;
    for (let i = scene.objects.length - 1; i >= 0; i--) {
      const o = scene.objects[i];
      if (o.visible === false) continue;
      const { w, h } = sizeOf(o, project.assets, ctx);
      const a = (-(o.rotation ?? 0) * Math.PI) / 180;
      const dx = wx - o.x, dy = wy - o.y;
      const lx = (dx * Math.cos(a) - dy * Math.sin(a)) / (o.scale ?? 1);
      const ly = (dx * Math.sin(a) + dy * Math.cos(a)) / (o.scale ?? 1);
      if (o.kind === 'circle' ? lx * lx + ly * ly <= (w / 2) ** 2 : Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2) return o;
    }
    return null;
  };

  const onHandle = (wx: number, wy: number): boolean => {
    const o = ed.object;
    if (!o) return false;
    const { w, h } = sizeOf(o, project.assets);
    const sc = o.scale ?? 1;
    const a = ((o.rotation ?? 0) * Math.PI) / 180;
    const lx = (w / 2) * sc, ly = (h / 2) * sc;
    const hx = o.x + lx * Math.cos(a) - ly * Math.sin(a);
    const hy = o.y + lx * Math.sin(a) + ly * Math.cos(a);
    return Math.hypot(wx - hx, wy - hy) < 12 / view.zoom;
  };

  const snapV = (v: number) => (snap ? Math.round(v / 8) * 8 : Math.round(v));

  const down = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const cx = e.clientX - r.left, cy = e.clientY - r.top;
    const w = toWorld(cx, cy);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (e.button === 2 || e.button === 1 || space.current) {
      drag.current = { mode: 'pan', sx: cx, sy: cy, ox: view.x, oy: view.y, start: null as any };
      return;
    }
    if (paint !== null && scene.tiles) {
      stroke.current++;
      drag.current = { mode: 'paint', sx: w.x, sy: w.y, ox: 0, oy: 0, start: null as any };
      paintAt(w.x, w.y);
      return;
    }
    if (onHandle(w.x, w.y) && ed.object) {
      drag.current = { mode: 'resize', id: ed.object.id, sx: w.x, sy: w.y, ox: 0, oy: 0, start: structuredClone(ed.object) };
      return;
    }
    const o = hit(w.x, w.y);
    ed.select(o?.id ?? null);
    if (o) drag.current = { mode: 'move', id: o.id, sx: w.x, sy: w.y, ox: o.x, oy: o.y, start: structuredClone(o) };
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = canvasRef.current!.getBoundingClientRect();
    const cx = e.clientX - r.left, cy = e.clientY - r.top;
    if (d.mode === 'pan') {
      setView((v) => ({ ...v, x: d.ox + cx - d.sx, y: d.oy + cy - d.sy }));
      return;
    }
    const w = toWorld(cx, cy);
    if (d.mode === 'paint') { paintAt(w.x, w.y); return; }
    if (d.mode === 'move') {
      ed.updateObject(d.id!, (o) => { o.x = snapV(d.ox + w.x - d.sx); o.y = snapV(d.oy + w.y - d.sy); }, `move-${d.id}`);
    } else {
      const s = d.start;
      const sc = s.scale ?? 1;
      const a = (-(s.rotation ?? 0) * Math.PI) / 180;
      const dx = w.x - s.x, dy = w.y - s.y;
      const lx = Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) / sc, ly = Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) / sc;
      ed.updateObject(d.id!, (o) => {
        if (o.kind === 'rect') { o.width = Math.max(4, snapV(lx * 2)); o.height = Math.max(4, snapV(ly * 2)); }
        else if (o.kind === 'circle') o.radius = Math.max(2, snapV(Math.max(lx, ly)));
        else if (o.kind === 'text') o.fontSize = Math.max(6, Math.round(((s.fontSize ?? 32) * ly) / Math.max(1, sizeOf(s, project.assets).h / 2)));
        else {
          const base = sizeOf(s, project.assets);
          o.scale = Math.max(0.05, Math.round((Math.max(lx / (base.w / 2), ly / (base.h / 2)) * sc) * 100) / 100);
        }
      }, `resize-${d.id}`);
    }
  };

  const up = () => { drag.current = null; };

  /** Paint (or rub out) the tile under a point; one drag is one undo step. */
  const paintAt = (wx: number, wy: number) => {
    const t = scene.tiles;
    if (!t || paint === null) return;
    const ts = t.size ?? 32;
    const col = Math.floor(wx / ts), row = Math.floor(wy / ts);
    const now = t.rows[row]?.[col] ?? '.';
    if (now === paint || (paint === '.' && now === ' ')) return;
    ed.update((p) => { const s = p.scenes.find((x) => x.id === scene.id)!; if (s.tiles) paintTile(s.tiles, col, row, paint); }, `paint-${stroke.current}`);
  };

  const startTiles = () => {
    if (!scene.tiles) ed.update((p) => { p.scenes.find((x) => x.id === scene.id)!.tiles = { size: 32, rows: [], colors: { ...DEFAULT_TILE_COLORS } }; });
    ed.select(null);
    setPaint((v) => (v === null ? '#' : null));
  };
  const palette = scene.tiles ? [...Object.keys(scene.tiles.colors ?? DEFAULT_TILE_COLORS), ...(scene.tiles.tileset ? '0123456789'.split('') : [])] : [];

  const wheel = (e: React.WheelEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const cx = e.clientX - r.left, cy = e.clientY - r.top;
    const k = e.deltaY > 0 ? 1 / 1.1 : 1.1;
    setView((v) => {
      const zoom = Math.min(Math.max(v.zoom * k, 0.1), 8);
      return { zoom, x: cx - ((cx - v.x) * zoom) / v.zoom, y: cy - ((cy - v.y) * zoom) / v.zoom };
    });
  };

  // Space bar = hand tool.
  useEffect(() => {
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !(e.target as HTMLElement).closest('input,textarea,select')) { space.current = true; e.preventDefault(); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') space.current = false; };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, []);

  // Drop an asset from the Assets panel, or picture files from the computer.
  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    const r = canvasRef.current!.getBoundingClientRect();
    const w = toWorld(e.clientX - r.left, e.clientY - r.top);
    let assetIds: string[] = [];
    const id = e.dataTransfer.getData('text/roar-asset');
    if (id) assetIds = [id];
    else if (e.dataTransfer.files.length) assetIds = (await importFiles(ed, e.dataTransfer.files)).filter((a) => a.type === 'image').map((a) => a.id);
    if (!assetIds.length) return;
    let last = '';
    ed.update((p) => {
      const s = p.scenes.find((x) => x.id === ed.sceneId)!;
      assetIds.forEach((aid, i) => {
        const a = p.assets.find((x) => x.id === aid);
        if (!a || a.type !== 'image') return;
        const o = makeObject('sprite', snapV(w.x + i * 24), snapV(w.y + i * 24), uniqueName(s, a.name), { asset: a.id, animation: Object.keys(a.animations ?? {})[0] });
        s.objects.push(o);
        last = o.id;
      });
    });
    if (last) ed.select(last);
  };

  return (
    <div className="sceneview" ref={wrapRef} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <canvas
        ref={canvasRef}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onWheel={wheel}
        onContextMenu={(e) => e.preventDefault()}
        data-testid="scene-canvas"
      />
      <div className="viewtools">
        <button className={snap ? 'on' : ''} onClick={() => setSnap(!snap)} title="Snap to an 8-pixel grid">Snap</button>
        <button onClick={() => setView({ x: 0, y: 0, zoom: 0 })} title="Show the whole game screen">Fit</button>
        <button className={paint !== null ? 'on' : ''} onClick={startTiles} title="Paint a level made of tiles (squares)" data-testid="tiles-btn">Tiles</button>
      </div>
      {paint !== null && scene.tiles && (
        <div className="tilebar" data-testid="tilebar">
          <span className="muted">Paint:</span>
          {palette.map((ch) => {
            const sheetUrl = scene.tiles!.tileset ? project.assets.find((a) => a.id === scene.tiles!.tileset)?.url : undefined;
            const ts = scene.tiles!.size ?? 32;
            const isDigit = /[0-9]/.test(ch);
            const style = isDigit && sheetUrl ? { backgroundImage: `url(${sheetUrl})`, backgroundPosition: `-${Number(ch) * ts}px 0`, backgroundSize: 'auto', width: ts, height: ts, transform: `scale(${18 / ts})`, transformOrigin: 'top left' } : { background: (scene.tiles!.colors ?? DEFAULT_TILE_COLORS)[ch] };
            return (
              <button key={ch} className={paint === ch ? 'on' : ''} onClick={() => setPaint(ch)} title={TILE_NAMES[ch] ?? (isDigit ? `Tile ${ch} from the picture` : ch)} data-tile={ch}>
                <i className="swatch"><i style={style} /></i>{TILE_NAMES[ch] ?? (isDigit ? ch : ch)}
              </button>
            );
          })}
          <button className={paint === '.' ? 'on' : ''} onClick={() => setPaint('.')} data-tile=".">Rubber</button>
          <span className="muted hint-inline">Drag to paint · right-drag to slide the view</span>
          <button onClick={() => setPaint(null)} data-testid="tiles-done">Done</button>
        </div>
      )}
    </div>
  );
}

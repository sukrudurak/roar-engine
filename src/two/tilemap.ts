/**
 * Tile maps: levels made of a grid of tiles, from rows of text or a Tiled (.json) file.
 * Downloaded the first time a game calls scene.tilemap().
 * @internal
 */
import { Assets, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import type { TileMap, TileMapOptions } from '../types2d';

type Cell = string | number;

interface Layer {
  /** What each cell shows: a tile number, or -1 for nothing. */
  tiles: number[];
  view: Container;
  sprites: (Sprite | Graphics | null)[];
}

class Map2D implements TileMap {
  readonly view = new Container();
  objects: TileMap['objects'] = [];
  private cells: Cell[];
  private solidGrid: boolean[];
  private main!: Layer;
  private cached = false;

  constructor(
    readonly cols: number,
    readonly rows: number,
    readonly size: number,
    readonly x: number,
    readonly y: number,
    cells: Cell[],
    private frames: Texture[],
    private tileOf: (c: Cell) => number,
    private colourOf: (c: Cell) => number | string | undefined,
    private isSolidCell: (c: Cell) => boolean,
  ) {
    this.cells = cells;
    this.solidGrid = cells.map((c) => isSolidCell(c));
    this.view.position.set(x, y);
  }

  get width() { return this.cols * this.size; }
  get height() { return this.rows * this.size; }

  /** @internal Draw one layer of tile numbers (or the main cells). */
  addLayer(tiles: number[] | null, isMain: boolean): void {
    const view = new Container();
    const sprites: Layer['sprites'] = [];
    const layer: Layer = { tiles: tiles ?? [], view, sprites };
    for (let i = 0; i < this.cols * this.rows; i++) {
      const s = tiles ? this.spriteForTile(tiles[i], i) : this.spriteForCell(this.cells[i], i);
      sprites.push(s);
      if (s) view.addChild(s);
    }
    this.view.addChild(view);
    if (isMain) this.main = layer;
  }

  /** @internal Bake the map into one picture when it is small enough (much faster to draw). */
  bake(): void {
    if (this.width <= 4096 && this.height <= 4096 && typeof this.view.cacheAsTexture === 'function') {
      this.view.cacheAsTexture(true);
      this.cached = true;
    }
  }

  find(what: string | number) {
    const out: { x: number; y: number; col: number; row: number }[] = [];
    this.cells.forEach((c, i) => {
      if (c === what) {
        const col = i % this.cols, row = Math.floor(i / this.cols);
        out.push({ x: this.x + (col + 0.5) * this.size, y: this.y + (row + 0.5) * this.size, col, row });
      }
    });
    return out;
  }

  tileAt(col: number, row: number): Cell {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return typeof this.cells[0] === 'number' ? -1 : '';
    return this.cells[row * this.cols + col];
  }

  setTile(col: number, row: number, what: Cell): void {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return;
    const i = row * this.cols + col;
    this.cells[i] = what;
    this.solidGrid[i] = this.isSolidCell(what);
    const layer = this.main;
    const old = layer.sprites[i];
    if (old) { old.removeFromParent(); old.destroy(); }
    const s = this.spriteForCell(what, i);
    layer.sprites[i] = s;
    if (s) layer.view.addChild(s);
    if (this.cached) this.view.updateCacheTexture?.();
  }

  cellAt(x: number, y: number) {
    return { col: Math.floor((x - this.x) / this.size), row: Math.floor((y - this.y) / this.size) };
  }

  isSolidAt(x: number, y: number): boolean {
    const { col, row } = this.cellAt(x, y);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;
    return this.solidGrid[row * this.cols + col];
  }

  destroy(): void {
    this.view.destroy({ children: true, context: true });   // free the blocks' drawing data too
  }

  private place(s: Sprite | Graphics, i: number): void {
    s.position.set((i % this.cols) * this.size, Math.floor(i / this.cols) * this.size);
  }

  private spriteForTile(t: number, i: number): Sprite | null {
    const tex = t >= 0 ? this.frames[t] : undefined;
    if (!tex) return null;
    const s = new Sprite(tex);
    s.width = s.height = this.size;
    this.place(s, i);
    return s;
  }

  private spriteForCell(c: Cell, i: number): Sprite | Graphics | null {
    const colour = this.colourOf(c);
    if (colour !== undefined) {
      const g = new Graphics().rect(0, 0, this.size, this.size).fill(colour);
      this.place(g, i);
      return g;
    }
    return this.spriteForTile(this.tileOf(c), i);
  }
}

async function cutTiles(url: string | undefined, size: number, pixelArt: boolean, spacing = 0, margin = 0): Promise<Texture[]> {
  if (!url) return [];
  const base: Texture = await Assets.load(url);
  if (pixelArt) base.source.scaleMode = 'nearest';
  const cols = Math.floor((base.width - margin * 2 + spacing) / (size + spacing));
  const rows = Math.floor((base.height - margin * 2 + spacing) / (size + spacing));
  const out: Texture[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      out.push(new Texture({ source: base.source, frame: new Rectangle(margin + c * (size + spacing), margin + r * (size + spacing), size, size) }));
  return out;
}

/** A level from rows of text (or numbers). */
export async function makeTileMap(opts: TileMapOptions, pixelArt: boolean): Promise<Map2D> {
  const rows = opts.map.length;
  if (!rows) throw new Error('[Roar.js] tilemap(): the map has no rows.');
  const cols = Math.max(...opts.map.map((r) => r.length));
  const cells: Cell[] = [];
  const numeric = typeof opts.map[0] !== 'string';
  for (let r = 0; r < rows; r++) {
    const row = opts.map[r];
    for (let c = 0; c < cols; c++) {
      if (numeric) cells.push((row as number[])[c] ?? -1);
      else cells.push((row as string)[c] ?? '.');
    }
  }
  const key = opts.key ?? {};
  const colours = opts.colors ?? {};
  const tileOf = (c: Cell): number => {
    if (typeof c === 'number') return c;
    if (c in key) return key[c];
    return /^[0-9]$/.test(c) ? Number(c) : -1;
  };
  const colourOf = (c: Cell) => (typeof c === 'string' && c in colours ? colours[c] : undefined);
  let isSolid: (c: Cell) => boolean;
  if (opts.solid === undefined) isSolid = (c) => tileOf(c) >= 0 || colourOf(c) !== undefined;
  else if (typeof opts.solid === 'string') {
    const set = new Set(opts.solid.split(''));
    isSolid = (c) => typeof c === 'string' && set.has(c);
  } else {
    const set = new Set(opts.solid);
    isSolid = (c) => set.has(tileOf(c));
  }
  const frames = await cutTiles(opts.tiles, opts.size, pixelArt);
  if (opts.tiles && !frames.length) console.warn(`[Roar.js] tilemap(): the picture "${opts.tiles}" is smaller than one tile (${opts.size}px).`);
  const map = new Map2D(cols, rows, opts.size, opts.x ?? 0, opts.y ?? 0, cells, frames, tileOf, colourOf, isSolid);
  map.addLayer(null, true);
  map.bake();
  return map;
}

/** A level made in the free Tiled map editor (saved as .json, orthogonal, tileset with one picture). */
export async function loadTiled(url: string, pixelArt: boolean, at: { x?: number; y?: number } = {}): Promise<Map2D> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`[Roar.js] Could not load the map "${url}" (${res.status}).`);
  const data = await res.json();
  if (data.orientation && data.orientation !== 'orthogonal') console.warn('[Roar.js] Only square (orthogonal) Tiled maps are ready; other kinds are coming soon.');
  const ts = (data.tilesets ?? [])[0];
  if (!ts || !ts.image) throw new Error('[Roar.js] Tiled map: please embed the tileset in the map (Map → Embed Tilesets) and use one tileset picture.');
  const baseUrl = new URL(url, location.href);
  const image = new URL(ts.image, baseUrl).href;
  const size = data.tilewidth as number;
  const frames = await cutTiles(image, size, pixelArt, ts.spacing ?? 0, ts.margin ?? 0);
  const first = ts.firstgid ?? 1;
  const cols = data.width as number, rows = data.height as number;
  const prop = (o: any, name: string) => (o?.properties ?? []).find((p: any) => p.name === name)?.value;
  const solidTiles = new Set<number>((ts.tiles ?? []).filter((t: any) => prop(t, 'solid') || prop(t, 'collides')).map((t: any) => t.id as number));

  const tileLayers = (data.layers ?? []).filter((l: any) => l.type === 'tilelayer' && Array.isArray(l.data));
  if (tileLayers.some((l: any) => typeof l.data === 'string' || l.encoding === 'base64'))
    throw new Error('[Roar.js] Tiled map: please save layers as CSV (Map → Map Properties → Tile Layer Format → CSV).');
  const toTile = (gid: number) => ((gid & 0x1fffffff) === 0 ? -1 : (gid & 0x1fffffff) - first);
  const marked = tileLayers.filter((l: any) => prop(l, 'solid') || prop(l, 'collides') || /solid|collision|wall|ground/i.test(l.name));
  const solidLayers = new Set(marked.length ? marked : solidTiles.size ? [] : tileLayers);

  const cells: number[] = new Array(cols * rows).fill(-1);
  const solid: boolean[] = new Array(cols * rows).fill(false);
  for (const l of tileLayers) {
    (l.data as number[]).forEach((gid, i) => {
      const t = toTile(gid);
      if (t < 0) return;
      cells[i] = t;
      if (solidLayers.has(l) || solidTiles.has(t)) solid[i] = true;
    });
  }
  const solidSet = new Set(solid.map((s, i) => (s ? i : -1)).filter((i) => i >= 0));
  const isSolidCell = (_: Cell) => false;
  const map = new Map2D(cols, rows, size, at.x ?? 0, at.y ?? 0, cells, frames, (c) => c as number, () => undefined, isSolidCell);
  // Tiled decides solids per place, not per tile, so set them directly.
  (map as any).solidGrid = cells.map((_, i) => solidSet.has(i));
  (map as any).isSolidCell = (c: Cell) => solidTiles.has(c as number) || (marked.length === 0 && solidTiles.size === 0 && (c as number) >= 0);
  const main = marked[marked.length - 1] ?? tileLayers[tileLayers.length - 1];
  for (const l of tileLayers) {
    if (l.visible === false) continue;
    map.addLayer((l.data as number[]).map(toTile), l === main);
  }
  for (const l of (data.layers ?? []).filter((l: any) => l.type === 'objectgroup')) {
    for (const o of l.objects ?? []) {
      const props: Record<string, unknown> = {};
      for (const p of o.properties ?? []) props[p.name] = p.value;
      map.objects.push({ name: o.name ?? '', type: o.type ?? o.class ?? '', x: (at.x ?? 0) + o.x, y: (at.y ?? 0) + o.y, width: o.width ?? 0, height: o.height ?? 0, properties: props });
    }
  }
  map.bake();
  return map;
}

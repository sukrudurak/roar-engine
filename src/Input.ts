/**
 * Input — keyboard, mouse and touch in one simple place.
 *
 * Use friendly names like "left", "right", "up", "down", "jump" or "action",
 * or any real key code such as "KeyW" or "Space".
 */

const ALIASES: Record<string, string[]> = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  jump: ['Space', 'ArrowUp', 'KeyW'],
  action: ['Space', 'Enter'],
};

export interface Pointer {
  /** Position in game coordinates (not screen pixels). */
  x: number;
  y: number;
  /** True while a mouse button or finger is held down. */
  down: boolean;
  /** True only on the frame the pointer was pressed. */
  pressed: boolean;
  /** True once the pointer has been used at least once. */
  active: boolean;
}

export class Input {
  private held = new Set<string>();
  private justPressed = new Set<string>();
  private pointerJustPressed = false;

  readonly pointer: Pointer = { x: 0, y: 0, down: false, pressed: false, active: false };

  constructor(private canvas: HTMLCanvasElement, private gameWidth: number, private gameHeight: number) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    canvas.style.touchAction = 'none';
  }

  /** Is this key (or alias) held down right now? */
  isDown(name: string): boolean {
    return this.codes(name).some((c) => this.held.has(c));
  }

  /** Was this key (or alias) pressed on this frame only? */
  wasPressed(name: string): boolean {
    return this.codes(name).some((c) => this.justPressed.has(c));
  }

  /** Any key, click or tap on this frame — handy for "press to start". */
  anyPressed(): boolean {
    return this.justPressed.size > 0 || this.pointerJustPressed;
  }

  /** -1, 0 or 1 on the horizontal axis (left / right). */
  axisX(): number {
    return (this.isDown('right') ? 1 : 0) - (this.isDown('left') ? 1 : 0);
  }

  /** -1, 0 or 1 on the vertical axis (up / down). */
  axisY(): number {
    return (this.isDown('down') ? 1 : 0) - (this.isDown('up') ? 1 : 0);
  }

  /** Called by the Game after every frame. */
  endFrame(): void {
    this.justPressed.clear();
    this.pointerJustPressed = false;
    this.pointer.pressed = false;
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
  }

  private codes(name: string): string[] {
    return ALIASES[name] ?? [name];
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.held.has(e.code)) this.justPressed.add(e.code);
    this.held.add(e.code);
    // Stop arrows and space scrolling the page while playing.
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  private onBlur = () => {
    this.held.clear();
    this.pointer.down = false;
  };

  private toGame(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * this.gameWidth;
    this.pointer.y = ((e.clientY - r.top) / r.height) * this.gameHeight;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.toGame(e);
    this.pointer.down = true;
    this.pointer.pressed = true;
    this.pointer.active = true;
    this.pointerJustPressed = true;
  };

  private onPointerMove = (e: PointerEvent) => {
    this.toGame(e);
  };

  private onPointerUp = () => {
    this.pointer.down = false;
  };
}

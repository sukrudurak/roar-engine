import type { Input } from '../Input';

const buttons = [
  'Space',
  'KeyR',
  'KeyH',
  'KeyK',
  'KeyG',
  'KeyF',
  'KeyC',
  'ShiftLeft',
  'KeyV',
  'KeyL',
  'KeyB',
  'KeyJ',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
];

function stick(x = 0, y = 0) {
  const length = Math.hypot(x, y);
  if (!Number.isFinite(length) || length <= 0.15) return { x: 0, y: 0 };
  const scale = Math.min(1, (length - 0.15) / 0.85) / length;
  return { x: x * scale, y: y * scale };
}

/** Combine Roar keyboard input, a standard gamepad and optional on-screen controls. */
export class CharacterControls {
  private held = new Set<string>();
  private taps = new Set<string>();
  private touch = new Map<number, string>();
  private movement = { x: 0, y: 0 };
  private listeners?: AbortController;

  /** Attach one movement stick and any buttons with data-key set to a keyboard code. */
  bind(root: HTMLElement, pad: HTMLElement) {
    this.dispose();
    this.listeners = new AbortController();
    const options = { signal: this.listeners.signal };
    let owner: number | undefined;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== owner) return;
      const r = pad.getBoundingClientRect();
      const x = (2 * (e.clientX - r.left)) / r.width - 1;
      const y = (2 * (e.clientY - r.top)) / r.height - 1;
      this.movement = stick(x, y);
      pad.style.setProperty('--stick-x', this.movement.x * 32 + '%');
      pad.style.setProperty('--stick-y', this.movement.y * 32 + '%');
    };
    const resetStick = () => {
      owner = undefined;
      this.movement = { x: 0, y: 0 };
      pad.style.removeProperty('--stick-x');
      pad.style.removeProperty('--stick-y');
    };
    pad.addEventListener(
      'pointerdown',
      (e) => {
        if (owner !== undefined || e.button !== 0) return;
        pad.setPointerCapture(e.pointerId);
        owner = e.pointerId;
        move(e);
      },
      options,
    );
    pad.addEventListener('pointermove', move, options);
    const keys = Array.from(root.querySelectorAll<HTMLElement>('[data-key]'));
    for (const key of keys) {
      key.addEventListener(
        'pointerdown',
        (e) => {
          if (e.button !== 0) return;
          key.setPointerCapture(e.pointerId);
          const code = key.dataset.key!;
          this.touch.set(e.pointerId, code);
          this.taps.add(code);
          key.classList.add('held');
        },
        options,
      );
      key.addEventListener(
        'click',
        (e) => {
          if (e.detail === 0) this.taps.add(key.dataset.key!);
        },
        options,
      );
    }
    for (const target of [pad, ...keys]) {
      const release = (e: PointerEvent) => {
        if (e.pointerId === owner) resetStick();
        this.touch.delete(e.pointerId);
        if (![...this.touch.values()].includes(target.dataset.key!)) target.classList.remove('held');
      };
      target.addEventListener('pointerup', release, options);
      target.addEventListener('pointercancel', release, options);
      target.addEventListener('lostpointercapture', release, options);
    }
    const reset = () => {
      resetStick();
      keys.forEach((k) => k.classList.remove('held'));
      this.touch.clear();
      this.taps.clear();
      this.held.clear();
    };
    window.addEventListener('blur', reset, options);
    options.signal.addEventListener('abort', reset);
  }

  /** Sample once per frame. Supply a pad explicitly to select a player or null to disable it. */
  sample(input: Pick<Input, 'axisX' | 'axisY' | 'isDown' | 'wasPressed'>, pad?: Gamepad | null) {
    if (pad === undefined && typeof navigator !== 'undefined') {
      try {
        pad = Array.from(navigator.getGamepads?.() ?? []).find(
          (p) => p?.connected && p.mapping === 'standard',
        );
      } catch {
        // Embedded pages can deny gamepad access.
      }
    }
    if (!pad?.connected || pad.mapping !== 'standard') pad = null;
    const held = new Set(this.touch.values());
    pad?.buttons.forEach((b, i) => {
      if (b.pressed && buttons[i]) held.add(buttons[i]);
    });
    const pressed = this.taps;
    this.taps = new Set();
    for (const code of held) if (!this.held.has(code)) pressed.add(code);
    this.held = held;
    const down = (code: string) => held.has(code) || input.isDown(code);
    const axis = (positive: string, negative: string) =>
      Number(held.has(positive)) - Number(held.has(negative));
    const left = stick(pad?.axes[0], pad?.axes[1]);
    const x = input.axisX() + axis('ArrowRight', 'ArrowLeft') + left.x + this.movement.x;
    const y = input.axisY() + axis('ArrowDown', 'ArrowUp') + left.y + this.movement.y;
    const length = Math.max(1, Math.hypot(x, y));
    const turn = Number(down('KeyQ')) - Number(down('KeyE')) - stick(pad?.axes[2]).x;
    return {
      x: x / length,
      y: y / length,
      turn: Math.max(-1, Math.min(1, turn)),
      isDown: down,
      wasPressed: (code: string) => pressed.has(code) || input.wasPressed(code),
    };
  }

  /** Remove pointer handlers and clear all held controls. */
  dispose() {
    this.listeners?.abort();
    this.listeners = undefined;
    this.held.clear();
  }
}

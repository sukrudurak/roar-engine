// Keyboard, mouse and touch input, with a stand-in window and canvas (Node has EventTarget).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const win = new EventTarget();
(globalThis as any).window = win;
const { Input } = await import('../src/Input');

function canvas(left = 100, top = 50, width = 400, height = 300) {
  const c = new EventTarget() as any;
  c.getBoundingClientRect = () => ({ left, top, width, height });
  c.style = {};
  return c as HTMLCanvasElement;
}
const key = (type: string, code: string) => { const e = new Event(type, { cancelable: true }) as any; e.code = code; win.dispatchEvent(e); return e as Event; };
const ptr = (target: EventTarget, type: string, clientX: number, clientY: number) => { const e = new Event(type) as any; e.clientX = clientX; e.clientY = clientY; target.dispatchEvent(e); };

test('keys: friendly names, held keys, a press counts for one frame only', () => {
  const i = new Input(canvas(), 800, 600);
  key('keydown', 'KeyA');
  assert.equal(i.isDown('left'), true, 'A is "left"');
  assert.equal(i.wasPressed('left'), true);
  assert.equal(i.anyPressed(), true);
  i.endFrame();
  assert.equal(i.wasPressed('left'), false, 'pressed only on the first frame');
  assert.equal(i.isDown('left'), true, 'still held');
  key('keydown', 'KeyA');   // the key repeats while held: not a new press
  assert.equal(i.wasPressed('left'), false);
  key('keyup', 'KeyA');
  assert.equal(i.isDown('left'), false);
  key('keydown', 'Space');
  assert.equal(i.isDown('jump') && i.isDown('action'), true, 'Space is both "jump" and "action"');
  assert.equal(i.isDown('KeyQ'), false, 'real key codes work too');
  i.destroy();
});

test('axes: opposite keys cancel out', () => {
  const i = new Input(canvas(), 800, 600);
  assert.equal(i.axisX(), 0);
  key('keydown', 'ArrowRight'); assert.equal(i.axisX(), 1);
  key('keydown', 'KeyA'); assert.equal(i.axisX(), 0, 'left and right together cancel');
  key('keyup', 'ArrowRight'); assert.equal(i.axisX(), -1);
  key('keydown', 'KeyS'); assert.equal(i.axisY(), 1, 'down is +1 (screen y grows downwards)');
  key('keydown', 'ArrowUp'); assert.equal(i.axisY(), 0);
  i.destroy();
});

test('arrows and space do not scroll the page; other keys are left alone', () => {
  const i = new Input(canvas(), 800, 600);
  assert.equal(key('keydown', 'ArrowDown').defaultPrevented, true);
  assert.equal(key('keydown', 'Space').defaultPrevented, true);
  assert.equal(key('keydown', 'KeyT').defaultPrevented, false, 'typing letters still works in the page');
  i.destroy();
});

test('leaving the window lets go of every key and the pointer (no stuck keys)', () => {
  const c = canvas();
  const i = new Input(c, 800, 600);
  key('keydown', 'KeyD');
  ptr(c, 'pointerdown', 150, 100);
  win.dispatchEvent(new Event('blur'));
  assert.equal(i.isDown('right'), false);
  assert.equal(i.pointer.down, false);
  i.destroy();
});

test('pointer: screen pixels become game coordinates, however big the canvas is shown', () => {
  const c = canvas(100, 50, 400, 300);   // a 800×600 game shown at 400×300 pixels, 100 px from the left
  const i = new Input(c, 800, 600);
  assert.equal(i.pointer.active, false);
  ptr(c, 'pointerdown', 300, 200);        // the centre of the canvas
  assert.deepEqual([i.pointer.x, i.pointer.y, i.pointer.nx, i.pointer.ny], [400, 300, 0, -0]);
  assert.equal(i.pointer.down && i.pointer.pressed && i.pointer.active, true);
  i.endFrame();
  assert.equal(i.pointer.pressed, false, 'pressed for one frame only');
  assert.equal(i.pointer.down, true);
  ptr(win, 'pointermove', 100, 50);       // top-left corner
  assert.deepEqual([i.pointer.x, i.pointer.y, i.pointer.nx, i.pointer.ny], [0, 0, -1, 1]);
  ptr(win, 'pointermove', 500, 350);      // bottom-right corner
  assert.deepEqual([i.pointer.x, i.pointer.y, i.pointer.nx, i.pointer.ny], [800, 600, 1, -1]);
  ptr(win, 'pointerup', 500, 350);
  assert.equal(i.pointer.down, false);
  ptr(c, 'pointerdown', 300, 200);
  win.dispatchEvent(new Event('pointercancel'));   // a touch the browser took over (a scroll gesture)
  assert.equal(i.pointer.down, false);
  i.destroy();
});

test('touch buttons and a new game size', () => {
  const c = canvas(0, 0, 400, 300);
  const i = new Input(c, 800, 600);
  i.setKey('jump', true);
  assert.equal(i.isDown('jump') && i.wasPressed('jump'), true, 'an on-screen button presses a friendly key');
  i.endFrame();
  i.setKey('jump', false);
  assert.equal(i.isDown('jump'), false);
  i.setSize(400, 300);
  ptr(c, 'pointerdown', 200, 150);
  assert.deepEqual([i.pointer.x, i.pointer.y], [200, 150]);
  i.destroy();
});

test('destroy: a stopped game no longer hears keys or the pointer', () => {
  const c = canvas();
  const i = new Input(c, 800, 600);
  i.destroy();
  key('keydown', 'KeyA');
  ptr(c, 'pointerdown', 300, 200);
  assert.equal(i.isDown('left'), false);
  assert.equal(i.pointer.active, false);
});

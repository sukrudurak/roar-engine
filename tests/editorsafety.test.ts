// Audit findings ROAR-039 and ROAR-040: the editor must never lose work quietly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveNow } from '../editor/src/idb';
import { newId } from '../editor/src/ids';

// A stand-in IndexedDB whose write transaction ends the way the browser chooses:
// 'complete', 'error' (an error event) or 'abort' (what browsers do when storage is full).
function fakeIdb(ending: 'complete' | 'error' | 'abort') {
  const db = {
    close() {},
    transaction() {
      const tx: any = { error: null, objectStore: () => ({ put() {} }) };
      setTimeout(() => {
        if (ending === 'complete') tx.oncomplete?.();
        else if (ending === 'error') { tx.error = new Error('write failed'); tx.onerror?.(); }
        else { tx.error = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' }); tx.onabort?.(); }
      }, 5);
      return tx;
    },
  };
  return {
    open() {
      const req: any = { result: db };
      setTimeout(() => req.onsuccess?.(), 1);
      return req;
    },
  };
}

const settle = <T>(p: Promise<T>, ms = 500) => Promise.race([p, new Promise<'hung'>((r) => setTimeout(() => r('hung'), ms))]);
const project: any = { format: 'roar-project', version: 2, name: 'T', scenes: [] };

test('autosave reports success when the write completes', async () => {
  (globalThis as any).indexedDB = fakeIdb('complete');
  assert.equal(await settle(saveNow(project)), true);
});

test('autosave reports failure on an error event', async () => {
  (globalThis as any).indexedDB = fakeIdb('error');
  assert.equal(await settle(saveNow(project)), false);
});

test('ROAR-039: autosave reports failure when storage is full (the transaction aborts) instead of never finishing', async () => {
  (globalThis as any).indexedDB = fakeIdb('abort');
  assert.equal(await settle(saveNow(project)), false);
});

test('autosave reports failure when IndexedDB is missing (some private modes)', async () => {
  (globalThis as any).indexedDB = undefined;
  assert.equal(await settle(saveNow(project)), false);
});

test('ROAR-040: all 256 input bytes map evenly or are rejected', (t) => {
  let first = 0;
  t.mock.method(crypto, 'getRandomValues', (bytes: Uint8Array) => {
    bytes.fill(0);
    bytes[0] = first;
    bytes[1] = 35;
    return bytes;
  });
  for (; first < 256; first++) {
    // The last four values must be skipped. The marker then becomes the first character.
    const suffix = first < 252 ? (first % 36).toString(36) + 'z0000000000' : 'z00000000000';
    assert.equal(newId('obj'), 'obj-' + suffix);
  }
});

test('ROAR-040: retry after an entire batch is rejected', (t) => {
  let draws = 0;
  t.mock.method(crypto, 'getRandomValues', (bytes: Uint8Array) => {
    assert.ok(++draws <= 2);
    return bytes.fill(draws === 1 ? 255 : 35);
  });
  assert.equal(newId('scene'), 'scene-zzzzzzzzzzzz');
  assert.equal(draws, 2);
});

test('ROAR-040: 200,000 distinct draws retain their prefix and full suffix', (t) => {
  let draw = 0;
  t.mock.method(crypto, 'getRandomValues', (bytes: Uint8Array) => {
    bytes.fill(0);
    let value = draw++;
    for (let i = 11; i >= 0; i--) {
      bytes[i] = value % 36;
      value = Math.floor(value / 36);
    }
    return bytes;
  });
  for (let i = 0; i < 200_000; i++) {
    assert.equal(newId('obj'), 'obj-' + i.toString(36).padStart(12, '0'));
  }
});

test('ROAR-040: real editor ids keep the prefix and base36 shape', () => {
  assert.match(newId('obj'), /^obj-[0-9a-z]{12}$/);
  assert.match(newId('scene'), /^scene-[0-9a-z]{12}$/);
});

test('ROAR-040: the old clock-based scheme really did repeat ids across sessions (reproduction)', () => {
  // The previous code: let counter = Date.now() % 100000; id = prefix-(counter++).toString(36).
  const oldSession = (now: number) => { let c = now % 100000; return () => `obj-${(c++).toString(36)}`; };
  const first = oldSession(1_765_000_000_000);
  const project = new Set(Array.from({ length: 40 }, () => first())); // a project with 40 objects
  const later = oldSession(1_765_000_000_000 + 100_000 * 7 + 10); // reopened a few minutes later
  const clash = Array.from({ length: 40 }, () => later()).filter((id) => project.has(id));
  assert.ok(clash.length > 0, 'the old scheme should clash in this timing');
});

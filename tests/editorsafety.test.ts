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

test('ROAR-040: ids have 12 characters and every character is used about equally', () => {
  const counts = new Map<string, number>();
  for (let i = 0; i < 20_000; i++) {
    const id = newId('obj').slice(4);
    assert.equal(id.length, 12);
    for (const c of id) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  // 240,000 characters over 36 symbols: about 6,667 each. The old way (byte % 36) gave 0-3 about 14% more.
  const expected = 240_000 / 36;
  for (const [c, n] of counts) assert.ok(Math.abs(n - expected) / expected < 0.06, `character ${c} appeared ${n} times`);
  assert.equal(counts.size, 36);
});

test('ROAR-040: new ids keep the old shape (prefix-base36)', () => {
  for (let i = 0; i < 100; i++) assert.match(newId('obj'), /^obj-[0-9a-z]+$/);
  assert.match(newId('scene'), /^scene-[0-9a-z]+$/);
});

test('ROAR-040: ids from different editor sessions do not repeat', () => {
  // Each "session" is a fresh run of the generator; the old one restarted from the clock (Date.now() % 100000),
  // so a session could hand out ids that a reopened project already used.
  const seen = new Set<string>();
  for (let i = 0; i < 200_000; i++) {
    const id = newId('obj');
    assert.ok(!seen.has(id), `id ${id} repeated after ${i} ids`);
    seen.add(id);
  }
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

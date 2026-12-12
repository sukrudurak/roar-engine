// ROAR-038: Roar Create must send the Hugging Face token only to Hugging Face.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadHeaders, isHuggingFaceUrl } from '../demo/hfauth';

const token = 'hf_example_not_a_real_token';

test('the token goes to Hugging Face hosts', () => {
  for (const url of ['https://huggingface.co/x/resolve/main/m.glb', 'https://cdn-lfs.huggingface.co/a/b', 'https://trellis-community-trellis.hf.space/gradio_api/file=/tmp/m.glb']) {
    assert.deepEqual(downloadHeaders(url, token), { Authorization: `Bearer ${token}` }, url);
  }
});

test('the token never goes to other hosts, look-alikes or plain http', () => {
  for (const url of [
    'https://evil.example/m.glb', 'https://huggingface.co.evil.example/m.glb', 'https://evilhuggingface.co/m.glb',
    'https://hf.space.evil.example/m.glb', 'http://huggingface.co/m.glb', 'javascript:alert(1)', 'not a url', '',
    'https://user@evil.example/?huggingface.co', 'https://evil.example/#.hf.space',
  ]) {
    assert.deepEqual(downloadHeaders(url, token), {}, url);
    assert.equal(isHuggingFaceUrl(url), false, url);
  }
});

test('without a token nothing is sent', () => {
  assert.deepEqual(downloadHeaders('https://huggingface.co/m.glb', ''), {});
  assert.deepEqual(downloadHeaders('https://huggingface.co/m.glb', 'not-a-token'), {});
});

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, devices } from 'playwright';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
};
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(
    /^(\.\.[/\\])+/,
    '',
  );
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const b = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const profile of [{}, devices['Pixel 7']]) {
    const p = await b.newPage(profile);
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => console.error(e));
    p.on('dialog', async (d) => {
      console.log(d.message());
      await d.accept();
    });
    await p.goto(base + '/editor/');
    await p.waitForSelector('[data-testid="welcome"]', { timeout: 5000 }).catch(() => {});
    if (await p.locator('[data-testid="welcome-close"]').count())
      await p.click('[data-testid="welcome-close"]');
    const project = {
      format: 'roar-project',
      version: 2,
      name: 'Graph',
      game: { mode: '3d', width: 800, height: 600, background: '#202030' },
      variables: {},
      assets: [],
      startScene: 's',
      scenes: [
        {
          id: 's',
          name: 'Main',
          objects: [{ kind: 'box', id: 'box', x: 0, y: 0, z: 0, name: 'ProbeBox', color: '#ffffff' }],
        },
      ],
    };
    await p.setInputFiles('input[type=file][accept*=json]', {
      name: 'graph.roar.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await p.locator('[data-testid="object-list"] li').filter({ hasText: 'ProbeBox' }).first().click();
    await p.getByText('Shader graph', { exact: true }).click();
    const edit = p.getByRole('button', { name: 'Edit nodes' });
    await edit.click();
    const frame = p.frameLocator('iframe[title="Shader Studio"]');
    await frame.locator('#kind').selectOption('sine');
    await frame.locator('#add').click();
    await frame.locator('article').nth(8).waitFor();
    await p.getByText('Apply graph', { exact: true }).click();
    await edit.click();
    await frame.locator('article').nth(8).waitFor();
    await p.locator('dialog').getByText('Cancel', { exact: true }).click();
    console.log(profile.isMobile ? 'Emulated phone' : 'Desktop', 'saved and reopened nine nodes');
    await p.close();
  }
} finally {
  await b.close();
  server.close();
}

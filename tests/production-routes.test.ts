import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../server/app.ts';
import { config } from '../server/core.ts';

test('production exposes the live landing page and keeps demo routes offline', async t => {
  const settings = config({
    NODE_ENV: 'production', APP_ORIGIN: 'https://dormly.example.test',
    DATABASE_URL: 'postgresql://127.0.0.1/unused', MAIL_JOB_KEY: '00'.repeat(32)
  });
  const app = await buildApp(settings, { logs: false, sockets: false });
  t.after(() => app.close());

  const landing = await app.inject('/');
  assert.equal(landing.statusCode, 200);
  assert.match(landing.body, /href="\/login"/);
  assert.match(landing.body, /href="\/register"/);
  assert.doesNotMatch(landing.body, /demo-page|index\.html|Открыть демо/);
  assert.equal((await app.inject('/client/landing.js')).statusCode, 200);
  for (const path of ['/login', '/register']) {
    const auth = await app.inject(path);
    assert.equal(auth.statusCode, 200);
    assert.match(auth.body, /href="\/">На главную/);
    assert.doesNotMatch(auth.body, /прототип Dormly|вымышленными|href="[^"]*\.html/);
  }
  assert.equal((await app.inject('/api/v1/health/live')).statusCode, 200);
  for (const path of ['/index.html', '/login.html', '/tasks.html', '/app.js']) {
    assert.equal((await app.inject(path)).statusCode, 404, path);
  }
});

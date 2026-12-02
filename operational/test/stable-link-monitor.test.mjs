import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { probeLoginPage } from '../../scripts/stable-link-monitor.mjs';

const login = '<title>SiteFlow | Demo</title><div id="app"></div>' +
  '<link href="/style.css"><script src="/app.mjs"></script>';
const host = 'siteflow.example';

test('login readiness checks the complete public page, including both entry assets', async (t) => {
  const server = createServer((req, res) => {
    if (req.headers.host !== host) { res.writeHead(421).end(); return; }
    if (req.url === '/health') {
      res.writeHead(200, {'Content-Type':'application/json'}).end('{"ok":true}');
      return;
    }
    if (req.url === '/gateway') {
      res.writeHead(502, {'ngrok-error-code':'ERR_NGROK_3004'}).end('Gateway error');
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    if (req.url === '/wrong') { res.end('<title>Visit Site</title>'); return; }
    if (req.url === '/partial') {
      res.setHeader('Content-Length', String(Buffer.byteLength(login) + 10));
    }
    res.setHeader('Connection', 'close');
    res.end(login);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const probe = (path) => probeLoginPage(base + path, {Host:host});
  assert.deepEqual(await probe('/'), {ok:true,status:200,gateway:null});
  assert.equal((await probe('/health')).ok, false);
  assert.equal((await probe('/wrong')).ok, false);
  assert.deepEqual(await probe('/gateway'), {ok:false,status:502,gateway:'ERR_NGROK_3004'});
  assert.deepEqual(await probe('/partial'), {ok:false,status:200,gateway:null});
});

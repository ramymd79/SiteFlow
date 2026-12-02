import {get} from 'node:http';
import {Readable} from 'node:stream';

function fetchEntryPoint(url, options) {
  if (!url.startsWith('http://127.0.0.1:')) return fetch(url, options);

  // For loopback the backend requires its configured virtual host. Fetch
  // rewrites Host, so use the native HTTP client on this local hop.
  return new Promise((resolve, reject) => {
    const request = get(url, options, (response) => {
      const status = response.statusCode;
      resolve({
        status,
        ok: status >= 200 && status < 300,
        headers: new Headers(response.headers),
        body: Readable.toWeb(response),
      });
    });
    request.on('error', reject);
  });
}

const probeTimeout = 8000;
const retryDelay = 12000;

export async function probeLoginPage(url, headers = {}) {
  let status = null, gateway = null;
  try {
    const response = await fetchEntryPoint(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(probeTimeout),
    });
    status = response.status;
    gateway = response.headers.get('ngrok-error-code');
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html')) {
      await response.body?.cancel();
      return { ok: false, status, gateway };
    }
    // The entry point is small. Bound the read even if the edge returns another page.
    const reader = response.body.getReader();
    let bytes = 0;
    let page = '';
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 16384) return { ok: false, status: response.status, gateway: null };
        page += decoder.decode(value, { stream: true });
      }
    } finally { await reader.cancel(); }
    const ok = page.includes('<title>SiteFlow |') && page.includes('id="app"') &&
      page.includes('src="/app.mjs"') && page.includes('href="/style.css"');
    return { ok, status: response.status, gateway: null };
  } catch { return { ok: false, status, gateway }; }
}

export function watchPublicLogin({ origin, backendOrigin, backendPort, onBadGateway }) {
  let timer, active = false, closed = false, failures = 0;
  const schedule = (delay) => {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(check, delay);
    timer.unref();
  };
  async function check() {
    if (closed || active) return;
    active = true;
    try {
      const local = await probeLoginPage('http://127.0.0.1:' + backendPort + '/', {
        Host: new URL(backendOrigin).host,
        'x-forwarded-proto': 'https',
      });
      if (closed) return;
      if (!local.ok) {
        failures = 0;
        schedule(retryDelay);
        return;
      }
      const publicPage = await probeLoginPage(origin + '/', { 'ngrok-skip-browser-warning': '1' });
      if (closed) return;
      if (publicPage.ok) {
        if (failures) console.log('SiteFlow public login page recovered.');
        failures = 0;
        schedule(15 * 60 * 1000);
        return;
      }

      // Network/DNS faults are handled by ngrok reconnect. Restart only for
      // repeated responses proving that the public gateway is reachable.
      const failedGateway = publicPage.status >= 500 || publicPage.status === 200;
      failures = failedGateway ? failures + 1 : 0;
      console.error('SiteFlow public login check failed (' +
        (publicPage.gateway?.match(/^ERR_NGROK_\d+$/)?.[0] ?? publicPage.status ?? 'no HTTP response') + ').');
      if (failures >= 3) {
        onBadGateway();
        return;
      }
      schedule(failedGateway ? retryDelay : 60 * 1000);
    } finally { active = false; }
  }
  schedule(0);
  return {
    reconnected() { if (!active) schedule(1500); },
    close() { closed = true; clearTimeout(timer); },
  };
}

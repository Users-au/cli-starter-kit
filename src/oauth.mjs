import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const callbackPath = '/oauth/callback';
const deviceGrant = 'urn:ietf:params:oauth:grant-type:device_code';
const scope = 'openid profile email';

export function projectOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Set USERSAU_ISSUER to your project HTTPS origin.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Set USERSAU_ISSUER to your project HTTPS origin.');
  }
  return url.origin;
}

export async function request(url, { body, accessToken, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers,
    cache: 'no-store',
    body: body && new URLSearchParams(body),
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  return { ok: response.ok, status: response.status, retryAfter: response.headers.get('Retry-After'), data: await response.json() };
}

export async function discover(issuer, signal, send = request) {
  const { ok, data } = await send(new URL('/.well-known/openid-configuration', issuer), { signal });
  if (!ok || data.issuer !== issuer) throw new Error('The discovery response did not match the project issuer.');
  return data;
}

function endpoint(issuer, metadata, field) {
  let url;
  try {
    url = new URL(metadata[field]);
  } catch {
    throw new Error(`The project does not advertise ${field}.`);
  }
  if (url.origin !== issuer || url.username || url.password || url.hash) {
    throw new Error(`Expected ${field} on the project origin.`);
  }
  return url;
}

function finishCallback(response, status, text) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  });
  response.end(text);
}

function matchesState(value, state) {
  const received = Buffer.from(value ?? '');
  const expected = Buffer.from(state);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function browserSignIn({ issuer, metadata, clientId, signal, openBrowser, send = request }) {
  const authorization = endpoint(issuer, metadata, 'authorization_endpoint');
  const token = endpoint(issuer, metadata, 'token_endpoint');
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)]);
  const server = createServer();
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal: timeout });
    const redirect = new URL(`http://127.0.0.1:${server.address().port}${callbackPath}`);

    const callback = new Promise((resolve, reject) => {
      timeout.addEventListener('abort', () => reject(new Error('Sign-in timed out or was cancelled.')), { once: true });
      server.on('request', (req, res) => {
        if (req.method !== 'GET' || req.headers.host !== redirect.host
          || !req.url?.startsWith('/') || req.url.startsWith('//')) {
          finishCallback(res, 404, 'Callback not found.');
          return;
        }
        const returned = new URL(req.url, redirect);
        if (returned.pathname !== callbackPath) {
          finishCallback(res, 404, 'Callback not found.');
          return;
        }
        if (!matchesState(returned.searchParams.get('state'), state)) {
          finishCallback(res, 400, 'This callback does not belong to the current sign-in.');
          return;
        }
        const code = returned.searchParams.get('code');
        if (!code || returned.searchParams.has('error')) {
          finishCallback(res, 400, 'Sign-in ended. Return to the terminal.');
          reject(new Error('The browser did not authorize sign-in.'));
          return;
        }
        finishCallback(res, 200, 'Sign-in received. Return to the terminal.');
        resolve(code);
      });
    });

    authorization.search = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: redirect.href,
      scope, state, code_challenge: challenge, code_challenge_method: 'S256',
    });
    const [code] = await Promise.all([callback, openBrowser(authorization.href)]);
    return exchange(token, {
      grant_type: 'authorization_code', client_id: clientId,
      code, code_verifier: verifier, redirect_uri: redirect.href,
    }, signal, send);
  } finally {
    server.close();
    server.closeIdleConnections();
  }
}

async function exchange(token, body, signal, send) {
  const result = await send(token, { body, signal });
  if (!result.ok || typeof result.data.access_token !== 'string') {
    throw new Error('The project could not issue an access token.');
  }
  return result.data.access_token;
}

export async function deviceSignIn({ issuer, metadata, clientId, signal, showCode, send = request, wait = delay }) {
  const authorization = endpoint(issuer, metadata, 'device_authorization_endpoint');
  const token = endpoint(issuer, metadata, 'token_endpoint');
  const { ok, data } = await send(authorization, { body: { client_id: clientId, scope }, signal });
  if (!ok || typeof data.device_code !== 'string' || typeof data.user_code !== 'string'
    || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error('Could not start device sign-in. Check the device-code Client ID.');
  }
  const verification = new URL(data.verification_uri);
  if (verification.protocol !== 'https:' || verification.username || verification.password) {
    throw new Error('The project returned an invalid verification URL.');
  }
  showCode({ userCode: data.user_code, verificationUri: verification.href });

  const deadline = performance.now() + data.expires_in * 1_000;
  let interval = Math.max(5, Number(data.interval) || 5) * 1_000;
  while (performance.now() + interval < deadline) {
    await wait(interval, undefined, { signal });
    let result;
    try {
      result = await send(token, { body: { client_id: clientId, grant_type: deviceGrant, device_code: data.device_code }, signal });
    } catch (error) {
      if (signal.aborted) throw error;
      interval *= 2;
      continue;
    }
    if (result.ok && typeof result.data.access_token === 'string') return result.data.access_token;
    if (result.data.error === 'authorization_pending') continue;
    if (result.status === 429) {
      interval = Math.max(interval + 5_000, (Number(result.retryAfter) || 0) * 1_000);
      continue;
    }
    if (result.data.error === 'slow_down') {
      interval += 5_000;
      continue;
    }
    if (result.data.error === 'expired_token') break;
    if (result.data.error === 'access_denied') throw new Error('Device access was denied.');
    throw new Error('The project rejected the device token request.');
  }
  throw new Error('The code expired. Start sign-in again.');
}

export async function profile({ issuer, metadata, accessToken, signal, send = request }) {
  const { ok, data } = await send(endpoint(issuer, metadata, 'userinfo_endpoint'), { accessToken, signal });
  if (!ok || typeof data.sub !== 'string') throw new Error('Could not load the signed-in user.');
  return data;
}

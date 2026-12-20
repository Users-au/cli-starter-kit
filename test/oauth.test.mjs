import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserSignIn, deviceSignIn, discover } from '../src/oauth.mjs';

const issuer = 'https://identity.example.com';
const metadata = {
  issuer,
  authorization_endpoint: issuer + '/oauth/authorize',
  token_endpoint: issuer + '/oauth/token',
  device_authorization_endpoint: issuer + '/oauth/device/code',
};
const signal = new AbortController().signal;

test('browser sign-in binds loopback, checks state and uses the original callback and verifier', async () => {
  let uri;
  let challenge;
  const token = await browserSignIn({
    issuer, metadata, clientId: 'test-id', signal,
    async openBrowser(url) {
      const authorization = new URL(url);
      uri = new URL(authorization.searchParams.get('redirect_uri'));
      challenge = authorization.searchParams.get('code_challenge');
      assert.equal(uri.hostname, '127.0.0.1');
      assert.ok(uri.port);
      assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
      const wrong = new URL(uri);
      wrong.search = '?code=other&state=wrong';
      assert.equal((await fetch(wrong)).status, 400);

      const valid = new URL(uri);
      valid.search = new URLSearchParams({ code: 'fixture-code', state: authorization.searchParams.get('state') });
      assert.equal((await fetch(valid)).status, 200);
    },
    async send(url, { body }) {
      assert.equal(url.href, metadata.token_endpoint);
      assert.equal(body.redirect_uri, uri.href);
      assert.equal(body.code, 'fixture-code');
      assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'), challenge);
      assert.equal(body.client_secret, undefined);
      return { ok: true, data: { access_token: 'fixture-token' } };
    },
  });
  assert.equal(token, 'fixture-token');
});

test('device sign-in backs off on slow_down and does not show the machine code', async () => {
  const delays = [];
  const polls = ['authorization_pending', 'slow_down', null];
  const token = await deviceSignIn({
    issuer, metadata, clientId: 'test-id', signal,
    async wait(ms) { delays.push(ms); },
    showCode(display) {
      assert.deepEqual(display, { userCode: 'BCDF-GHJK', verificationUri: issuer + '/device' });
    },
    async send(url, { body }) {
      if (url.pathname === '/oauth/device/code') {
        return { ok: true, data: {
          device_code: 'fixture-machine-code', user_code: 'BCDF-GHJK',
          verification_uri: issuer + '/device', expires_in: 600, interval: 5,
        } };
      }
      assert.equal(body.device_code, 'fixture-machine-code');
      const error = polls.shift();
      return error ? { ok: false, data: { error } } : { ok: true, data: { access_token: 'fixture-token' } };
    },
  });
  assert.equal(token, 'fixture-token');
  assert.deepEqual(delays, [5000, 5000, 10000]);
});

test('discovery checks the issuer from the project response', async () => {
  await assert.rejects(
    discover(issuer, signal, async () => ({ ok: true, data: { issuer: 'https://other.example' } })),
    /did not match/,
  );
});

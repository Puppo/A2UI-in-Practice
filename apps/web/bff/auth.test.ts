import { generateKeyPairSync, sign } from 'node:crypto';
import { expect, it } from 'vitest';
import { authenticate, isSameOriginJson } from './auth.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const keys = async () => ({ local: publicKey.export({ type: 'spki', format: 'pem' }).toString() });
const audience = '/projects/123/locations/europe-west1/services/web-bff';

function assertion(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://cloud.google.com/iap', aud: audience, iat: now - 60, exp: now + 300,
    sub: 'viewer-id', email: 'user@example.com', ...overrides,
  };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${encode({ alg: 'ES256', kid: 'local' })}.${encode(claims)}`;
  const signature = sign('sha256', Buffer.from(body), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${body}.${signature.toString('base64url')}`;
}

function session(token?: string) {
  return authenticate({
    'x-ops-role': 'viewer',
    'x-goog-iap-jwt-assertion': token,
  }, audience, keys);
}

it('gives both Google users the same mock actions and rejects service accounts', async () => {
  expect((await session(assertion()))?.role).toBe('operator');
  expect(await session(assertion({ email: 'bot@project.iam.gserviceaccount.com' }))).toBeNull();
  expect((await session(assertion({ sub: 'operator-id' })))?.role).toBe('operator');
});

it('rejects missing, invalid and tampered assertions', async () => {
  expect(await session()).toBeNull();
  const valid = assertion();
  const parts = valid.split('.');
  parts[1] = assertion({ sub: 'operator-id' }).split('.')[1]!;
  expect(await session(parts.join('.'))).toBeNull();
  for (const claims of [{ iss: 'wrong' }, { aud: 'wrong' }, { exp: 1 }, { sub: '' }]) {
    expect(await session(assertion(claims))).toBeNull();
  }
});

it('requires same-origin browser JSON posts', () => {
  const json = { 'content-type': 'application/json' };
  expect(isSameOriginJson({ ...json, 'sec-fetch-site': 'same-origin' })).toBe(true);
  expect(isSameOriginJson({ ...json, 'sec-fetch-site': 'cross-site' })).toBe(false);
  expect(isSameOriginJson(json)).toBe(false);
  expect(isSameOriginJson({ 'sec-fetch-site': 'same-origin' })).toBe(false);
});

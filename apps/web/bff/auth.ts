import type { IncomingHttpHeaders } from 'node:http';
import { OAuth2Client } from 'google-auth-library';
import { parseUserRole, type UserRole } from '@a2ui-ops/catalog';

const client = new OAuth2Client();
const issuer = 'https://cloud.google.com/iap';
const fetchKeys = () => client.getIapPublicKeys();
let cachedKeys: ReturnType<typeof fetchKeys> | undefined;
let refreshAt = 0;

async function getKeys() {
  if (!cachedKeys || Date.now() >= refreshAt) {
    refreshAt = Date.now() + 5 * 60_000;
    cachedKeys = fetchKeys().catch((error) => {
      cachedKeys = undefined;
      throw error;
    });
  }
  return (await cachedKeys).pubkeys;
}

export interface Session {
  id: string;
  email: string;
  role: UserRole;
  demo: boolean;
}

export async function authenticate(
  headers: IncomingHttpHeaders,
  audience: string | false,
  loadKeys = getKeys,
): Promise<Session | null> {
  if (audience === false) {
    return { id: 'demo', email: '', demo: true, role: parseUserRole(headers['x-ops-role']) };
  }
  const token = headers['x-goog-iap-jwt-assertion'];
  if (!audience || typeof token !== 'string' || !token) return null;
  const keys = await loadKeys();
  try {
    const ticket = await client.verifySignedJwtWithCertsAsync(token, keys, audience, [issuer]);
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email || payload.exp <= Date.now() / 1000) return null;
    // IAP's allAuthenticatedUsers binding also admits service accounts.
    if (/@(?:[^@]+[.])?gserviceaccount[.]com$/i.test(payload.email)) return null;
    return {
      id: payload.sub,
      email: payload.email,
      role: 'operator',
      demo: false,
    };
  } catch {
    // Verification errors can include the raw assertion. Never log them.
    return null;
  }
}

export function isSameOriginJson(headers: IncomingHttpHeaders): boolean {
  return headers['sec-fetch-site'] === 'same-origin' &&
    headers['content-type']?.split(';')[0]?.trim().toLowerCase() === 'application/json';
}

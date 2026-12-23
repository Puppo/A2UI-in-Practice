import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { GoogleAuth } from 'google-auth-library';
import { authenticate, isSameOriginJson, type Session } from './auth.js';

for (const candidate of [
  fileURLToPath(new URL('../../../.env.local', import.meta.url)),
  fileURLToPath(new URL('../../../.env', import.meta.url)),
  fileURLToPath(new URL('../.env.local', import.meta.url)),
  fileURLToPath(new URL('../.env', import.meta.url)),
]) {
  if (existsSync(candidate)) {
    loadEnvFile(candidate);
  }
}

const PORT = Number(process.env.PORT ?? 3000);
const AGENT_URL = (process.env.AGENT_URL ?? 'http://localhost:8080').replace(/\/+$/, '');
const AGENT_AUTH_MODE = process.env.AGENT_AUTH_MODE ?? (AGENT_URL.startsWith('https://') ? 'iam' : 'dev');
const demo = AGENT_AUTH_MODE === 'dev' && !process.env.K_SERVICE && process.env.NODE_ENV !== 'production';
const audience = demo ? false : (process.env.IAP_AUDIENCE?.trim() ?? '');
if (!demo && (AGENT_AUTH_MODE !== 'iam' || !audience)) {
  throw new Error('Production requires AGENT_AUTH_MODE=iam and IAP_AUDIENCE.');
}
const LOCAL_BFF_TOKEN = process.env.AGENT_LOCAL_TOKEN;
const STATIC_DIR = fileURLToPath(new URL('../dist', import.meta.url));

const googleAuth = new GoogleAuth();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

/**
 * Resolves the Authorization header for private Cloud Run agent calls.
 * - In Cloud Run (`AGENT_AUTH_MODE=iam`): mints a Google OIDC ID token for AGENT_URL
 *   using the BFF's attached service account (granted roles/run.invoker).
 * - In local dev (`AGENT_AUTH_MODE=dev`): attaches AGENT_LOCAL_TOKEN when configured.
 */
async function buildAgentAuthHeaders(role: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Ops-Role': role,
  };

  if (AGENT_AUTH_MODE === 'iam') {
    const idTokenClient = await googleAuth.getIdTokenClient(AGENT_URL);
    const requestHeaders = await idTokenClient.getRequestHeaders(AGENT_URL);
    const authHeader =
      requestHeaders instanceof Headers
        ? requestHeaders.get('authorization')
        : (requestHeaders as Record<string, string>).Authorization ??
          (requestHeaders as Record<string, string>).authorization;
    if (authHeader) {
      headers.Authorization = authHeader;
    }
  } else if (LOCAL_BFF_TOKEN) {
    headers.Authorization = `Bearer ${LOCAL_BFF_TOKEN}`;
  }

  return headers;
}

async function readRawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function proxySseChat(req: IncomingMessage, res: ServerResponse, role: Session['role']): Promise<void> {
  const body = await readRawBody(req);
  const upstreamAbort = new AbortController();

  res.on('close', () => {
    upstreamAbort.abort();
  });

  const headers = await buildAgentAuthHeaders(role);
  const upstream = await fetch(`${AGENT_URL}/api/chat`, {
    method: 'POST',
    headers,
    body,
    signal: upstreamAbort.signal,
  });

  if (!upstream.ok || !upstream.body) {
    const errorText = await upstream.text().catch(() => 'Agent upstream error.');
    res.writeHead(upstream.status || 502, { 'Content-Type': 'application/json' });
    res.end(errorText);
    return;
  }

  // Unbuffered SSE proxy headers: disable proxy buffering and flush headers immediately.
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  const reader = upstream.body.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done || res.writableEnded || res.destroyed) break;
      if (value && value.byteLength > 0) {
        res.write(Buffer.from(value));
      }
    }
  } finally {
    reader.releaseLock();
    if (!res.writableEnded) {
      res.end();
    }
  }
}

async function proxyJsonPost(
  req: IncomingMessage,
  res: ServerResponse,
  upstreamPath: string,
  role: Session['role'],
): Promise<void> {
  const body = await readRawBody(req);
  const headers = await buildAgentAuthHeaders(role);
  const upstream = await fetch(`${AGENT_URL}${upstreamPath}`, {
    method: 'POST',
    headers,
    body,
  });

  const text = await upstream.text();
  res.writeHead(upstream.status, {
    'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
  });
  res.end(text);
}

async function serveStatic(pathname: string, res: ServerResponse): Promise<void> {
  const safePath = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  const candidate = join(STATIC_DIR, safePath);

  try {
    const data = await readFile(candidate);
    const mime = MIME_TYPES[extname(candidate)] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  } catch {
    try {
      const indexHtml = await readFile(join(STATIC_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
    } catch {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Frontend bundle not built. Run pnpm build first.' }));
    }
  }
}

const server = createServer(async (req, res) => {
  const url = new URL('http://localhost/' + (req.url ?? '').replace(/^\/+/, ''));
  let session: Session | null;
  try {
    session = await authenticate(req.headers, audience);
  } catch {
    res.writeHead(503).end('Identity verification unavailable');
    return;
  }
  if (!session) {
    res.writeHead(401).end('Authentication required');
    return;
  }
  if (!session.demo && req.method === 'POST' && !isSameOriginJson(req.headers)) {
    res.writeHead(403).end('Expected same-origin JSON');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/me') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(session));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    buildAgentAuthHeaders('viewer')
      .then((headers) => fetch(`${AGENT_URL}/health`, { headers }))
      .then((r) => r.json())
      .then((agentHealth) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            bffAuthMode: AGENT_AUTH_MODE,
            ...(typeof agentHealth === 'object' && agentHealth !== null ? agentHealth : {}),
          }),
        );
      })
      .catch(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'degraded', mode: 'offline', bffAuthMode: AGENT_AUTH_MODE }));
      });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/chat') {
    proxySseChat(req, res, session.role).catch((error) => {
      console.error('[bff] SSE proxy error:', error);
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Failed to connect to private agent service.' }));
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/action') {
    proxyJsonPost(req, res, '/api/action', session.role).catch((error) => {
      console.error('[bff] Action proxy error:', error);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Failed to forward action to agent service.' }));
    });
    return;
  }

  void serveStatic(url.pathname, res);
});

server.listen(PORT, () => {
  console.log(
    `[web-bff] Listening on http://localhost:${PORT} -> ${AGENT_URL} (auth=${AGENT_AUTH_MODE})`,
  );
});

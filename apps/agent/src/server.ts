import './load-env.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { createRunConfig, InMemoryRunner, StreamingMode, type Event } from '@google/adk';
import type { AgentToRendererMessage, StreamPart } from '@a2ui/agent';
import {
  MitigationSubmissionSchema,
  parseUserRole,
  type UserRole,
} from '@a2ui-ops/catalog';
import { createA2uiProcessor, OPS_CATALOG_ID } from './a2ui-catalog.js';
import { createOpsAgent, getAgentMode } from './agent.js';
import { applyMitigationAction } from './data/ops-data.js';

const PORT = Number(process.env.PORT ?? 8080);
const MAX_BODY_BYTES = 64 * 1024;
const REQUIRE_AUTH = process.env.REQUIRE_AUTH === 'true';
const LOCAL_BFF_TOKEN = process.env.AGENT_LOCAL_TOKEN;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN;

class PayloadTooLargeError extends Error {}

interface ChatRequestBody {
  prompt?: unknown;
  metadata?: unknown;
}

interface ActionRequestBody {
  surfaceId?: unknown;
  action?: {
    name?: unknown;
    context?: Record<string, unknown>;
  };
  dataModel?: {
    surfaces?: Record<string, Record<string, unknown>>;
  };
}

function setCorsHeaders(res: ServerResponse): void {
  if (!ALLOWED_ORIGIN) return;
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Ops-Role');
}

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Defense-in-depth auth gate for the private agent service.
 * On Cloud Run, ingress IAM (--no-allow-unauthenticated + roles/run.invoker) validates
 * Google OIDC ID tokens before requests reach the container; REQUIRE_AUTH=true also
 * enforces a Bearer token check locally and in container tests.
 */
function isAuthorizedRequest(req: IncomingMessage): boolean {
  if (!REQUIRE_AUTH) return true;
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  if (LOCAL_BFF_TOKEN) {
    return safeTokenEquals(token, LOCAL_BFF_TOKEN);
  }
  // On Cloud Run, Google Cloud IAM already verified the OIDC JWT signature before forwarding.
  return token.split('.').length === 3;
}

function readRoleFromRequest(req: IncomingMessage): UserRole {
  const raw = req.headers['x-ops-role'];
  return parseUserRole(Array.isArray(raw) ? raw[0] : raw);
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    totalBytes += buffer.byteLength;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError('Request body exceeds 64 KB limit.');
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;

  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SyntaxError('Request body must be a JSON object.');
  }
  return parsed as T;
}

function writeSseEvent(res: ServerResponse, payload: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function extractTextFromEvent(event: Event): string {
  const parts = event.content?.parts ?? [];
  let text = '';
  for (const part of parts) {
    if (part.text && !part.thought) {
      text += part.text;
    }
  }
  return text;
}

function enableSendDataModel(messages: AgentToRendererMessage[]): AgentToRendererMessage[] {
  return messages.map((message) => {
    if ('createSurface' in message && message.createSurface) {
      return {
        ...message,
        createSurface: {
          ...message.createSurface,
          sendDataModel: true,
        },
      };
    }
    return message;
  });
}

function emitStreamParts(res: ServerResponse, parts: StreamPart[]): void {
  for (const part of parts) {
    if (part.type === 'text') {
      writeSseEvent(res, { type: 'text', text: part.text });
    } else if (part.type === 'a2ui') {
      writeSseEvent(res, { type: 'a2ui', messages: enableSendDataModel(part.a2ui) });
    } else if (part.type === 'error') {
      writeSseEvent(res, { type: 'error', message: part.error.message });
    }
  }
}

async function handleChat(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!isAuthorizedRequest(req)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized: missing or invalid IAM Bearer token.' }));
    return;
  }

  const role = readRoleFromRequest(req);

  let body: ChatRequestBody;
  try {
    body = await readJsonBody<ChatRequestBody>(req);
  } catch (error) {
    const status = error instanceof PayloadTooLargeError ? 413 : 400;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: error instanceof PayloadTooLargeError ? error.message : 'Invalid JSON request body.',
      }),
    );
    return;
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Missing required string field: prompt.' }));
    return;
  }

  let a2uiProcessor;
  try {
    a2uiProcessor = createA2uiProcessor(body.metadata, role);
  } catch (error) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Failed to negotiate A2UI capabilities.',
      }),
    );
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  let clientDisconnected = false;
  res.on('close', () => {
    clientDisconnected = true;
  });

  const agent = createOpsAgent(a2uiProcessor.promptSnippet, role);
  const runner = new InMemoryRunner({
    appName: 'cloud_ops_inspector',
    agent,
  });

  const a2uiStream = a2uiProcessor.openStream({ afterRejectedBlock: 'continue' });
  let sawPartialText = false;

  try {
    for await (const event of runner.runEphemeral({
      userId: `ops-${role}`,
      newMessage: {
        role: 'user',
        parts: [{ text: prompt }],
      },
      runConfig: createRunConfig({
        streamingMode: StreamingMode.SSE,
      }),
    })) {
      if (clientDisconnected) break;

      if (event.errorMessage) {
        writeSseEvent(res, { type: 'error', message: event.errorMessage });
        continue;
      }

      const chunk = extractTextFromEvent(event);
      if (!chunk) {
        if (!event.partial) {
          sawPartialText = false;
        }
        continue;
      }

      if (event.partial) {
        sawPartialText = true;
        emitStreamParts(res, a2uiStream.feed(chunk));
      } else if (!sawPartialText) {
        emitStreamParts(res, a2uiStream.feed(chunk));
      } else {
        sawPartialText = false;
      }
    }

    if (!clientDisconnected) {
      emitStreamParts(res, a2uiStream.close());
      writeSseEvent(res, { type: 'done', mode: getAgentMode(), role });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected agent error.';
    writeSseEvent(res, { type: 'error', message });
  } finally {
    await runner.close();
    if (!res.writableEnded) {
      res.end();
    }
  }
}

async function handleAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!isAuthorizedRequest(req)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized: missing or invalid IAM Bearer token.' }));
    return;
  }

  const role = readRoleFromRequest(req);
  if (role !== 'operator') {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Forbidden: mitigation actions require the operator role.' }));
    return;
  }

  let body: ActionRequestBody;
  try {
    body = await readJsonBody<ActionRequestBody>(req);
  } catch (error) {
    const status = error instanceof PayloadTooLargeError ? 413 : 400;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: error instanceof PayloadTooLargeError ? error.message : 'Invalid JSON request body.',
      }),
    );
    return;
  }

  const surfaceId = typeof body.surfaceId === 'string' && body.surfaceId ? body.surfaceId : 'main';
  const actionName = typeof body.action?.name === 'string' ? body.action.name : '';

  if (actionName !== 'mitigate_service') {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Unsupported action: ${actionName || 'unknown'}` }));
    return;
  }

  const surfaceState = body.dataModel?.surfaces?.[surfaceId];
  const syncedMitigation =
    typeof surfaceState?.mitigation === 'object' && surfaceState.mitigation !== null
      ? (surfaceState.mitigation as Record<string, unknown>)
      : {};
  const context = body.action?.context ?? {};

  const parsed = MitigationSubmissionSchema.safeParse({
    service: syncedMitigation.service ?? context.service,
    replicas: Number(syncedMitigation.replicas ?? context.replicas),
    reason: syncedMitigation.reason ?? context.reason,
  });

  if (!parsed.success) {
    res.writeHead(422, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: parsed.error.issues.map((issue) => issue.message).join(' '),
      }),
    );
    return;
  }

  const result = applyMitigationAction(parsed.data);
  if (!result) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'No incident found for this service.' }));
    return;
  }

  const messages: AgentToRendererMessage[] = [
    {
      version: '1.0',
      updateDataModel: {
        surfaceId,
        path: '/targetService',
        value: result.service,
      },
    },
    {
      version: '1.0',
      updateDataModel: {
        surfaceId,
        path: '/mitigation/statusText',
        value: `Applied at ${result.appliedAt.slice(11, 19)} UTC (incident ${result.incidentStatus})`,
      },
    },
    {
      version: '1.0',
      updateDataModel: {
        surfaceId,
        path: '/mitigation/result',
        value: result.message,
      },
    },
  ];

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ messages }));
}

const server = createServer((req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        mode: getAgentMode(),
        catalogId: OPS_CATALOG_ID,
        authRequired: REQUIRE_AUTH,
      }),
    );
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/chat') {
    handleChat(req, res).catch((error) => {
      console.error('[agent] Unhandled error in /api/chat:', error);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error.' }));
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/action') {
    handleAction(req, res).catch((error) => {
      console.error('[agent] Unhandled error in /api/action:', error);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error.' }));
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(
    `[agent] Cloud Ops Inspector listening on http://localhost:${PORT} (mode=${getAgentMode()}, auth=${REQUIRE_AUTH})`,
  );
});

import './load-env.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRunConfig, InMemoryRunner, StreamingMode, type Event } from '@google/adk';
import type { StreamPart } from '@a2ui/agent';
import { BASIC_CATALOG_ID, createA2uiProcessor } from './a2ui-catalog.js';
import { createOpsAgent, getAgentMode } from './agent.js';

const PORT = Number(process.env.PORT ?? 8080);
const MAX_BODY_BYTES = 64 * 1024;

class PayloadTooLargeError extends Error {}

interface ChatRequestBody {
  prompt?: unknown;
  metadata?: unknown;
}

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

async function readJsonBody(req: IncomingMessage): Promise<ChatRequestBody> {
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
  if (!raw) return {};

  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SyntaxError('Request body must be a JSON object.');
  }
  return parsed as ChatRequestBody;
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

function emitStreamParts(res: ServerResponse, parts: StreamPart[]): void {
  for (const part of parts) {
    if (part.type === 'text') {
      writeSseEvent(res, { type: 'text', text: part.text });
    } else if (part.type === 'a2ui') {
      writeSseEvent(res, { type: 'a2ui', messages: part.a2ui });
    } else if (part.type === 'error') {
      writeSseEvent(res, { type: 'error', message: part.error.message });
    }
  }
}

async function handleChat(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let body: ChatRequestBody;
  try {
    body = await readJsonBody(req);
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
    a2uiProcessor = createA2uiProcessor(body.metadata);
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

  const agent = createOpsAgent(a2uiProcessor.promptSnippet);
  const runner = new InMemoryRunner({
    appName: 'cloud_ops_inspector',
    agent,
  });

  const a2uiStream = a2uiProcessor.openStream({ afterRejectedBlock: 'continue' });
  let sawPartialText = false;

  try {
    for await (const event of runner.runEphemeral({
      userId: 'ops-engineer',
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
        // Reset between tool-call turns so the next model turn streams cleanly.
        if (!event.partial) {
          sawPartialText = false;
        }
        continue;
      }

      if (event.partial) {
        sawPartialText = true;
        emitStreamParts(res, a2uiStream.feed(chunk));
      } else if (!sawPartialText) {
        // Fallback when a model turn returns a single non-partial event.
        emitStreamParts(res, a2uiStream.feed(chunk));
      } else {
        // ADK emits a final aggregated event after partial chunks; skip feeding it twice.
        sawPartialText = false;
      }
    }

    if (!clientDisconnected) {
      emitStreamParts(res, a2uiStream.close());
      writeSseEvent(res, { type: 'done', mode: getAgentMode() });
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
        catalogId: BASIC_CATALOG_ID,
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

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(
    `[agent] Cloud Ops Inspector listening on http://localhost:${PORT} (mode=${getAgentMode()})`,
  );
});

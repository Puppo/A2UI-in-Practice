import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRunConfig, InMemoryRunner, StreamingMode, type Event } from '@google/adk';
import type { StreamPart } from '@a2ui/agent';
import { BASIC_CATALOG_ID, createA2uiProcessor } from './a2ui-catalog.js';
import { createOpsAgent, getAgentMode } from './agent.js';

const PORT = Number(process.env.PORT ?? 8080);

interface ChatRequestBody {
  prompt?: string;
  metadata?: Record<string, unknown>;
}

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

async function readJsonBody(req: IncomingMessage): Promise<ChatRequestBody> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? (JSON.parse(raw) as ChatRequestBody) : {};
}

function writeSseEvent(res: ServerResponse, payload: unknown): void {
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
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid JSON request body.' }));
    return;
  }

  const prompt = body.prompt?.trim();
  if (!prompt) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Missing required field: prompt.' }));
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

    emitStreamParts(res, a2uiStream.close());
    writeSseEvent(res, { type: 'done', mode: getAgentMode() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected agent error.';
    writeSseEvent(res, { type: 'error', message });
  } finally {
    await runner.close();
    res.end();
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
    void handleChat(req, res);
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

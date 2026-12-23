import type { ProcessableMessage } from '@a2ui/web_core';
import type { UserRole } from '@a2ui-ops/catalog';

export type GenerationStrategy = 'freeform' | 'template';

export interface TurnMetrics {
  strategy: GenerationStrategy;
  ttfcMs: number | null;
  totalMs: number;
  frameCount: number;
  retryAttempts: number;
  recoveredByRetry: boolean;
  usedFallback: boolean;
}

export type ChatStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'a2ui'; messages: ProcessableMessage[] }
  | { type: 'retry'; attempt: number; reason: string }
  | { type: 'fallback'; reason: string; retryAttempts: number; summary: string }
  | { type: 'error'; message: string }
  | { type: 'done'; mode: string; role?: UserRole; metrics?: TurnMetrics };

export interface StreamChatOptions {
  prompt: string;
  rendererCapabilities: unknown;
  role: UserRole;
  strategy: GenerationStrategy;
  signal?: AbortSignal;
}

function parseSseFrame(frame: string): ChatStreamEvent[] {
  const events: ChatStreamEvent[] = [];
  for (const line of frame.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const json = line.slice(5).trim();
    if (!json) continue;
    try {
      events.push(JSON.parse(json) as ChatStreamEvent);
    } catch {
      events.push({ type: 'error', message: 'Received a malformed SSE frame from the agent.' });
    }
  }
  return events;
}

export async function* streamChat({
  prompt,
  rendererCapabilities,
  role,
  strategy,
  signal,
}: StreamChatOptions): AsyncGenerator<ChatStreamEvent, void> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Ops-Role': role,
    },
    body: JSON.stringify({
      prompt,
      strategy,
      metadata: {
        a2uiRendererCapabilities: rendererCapabilities,
      },
    }),
    signal,
  });

  if (!response.ok || !response.body) {
    const fallback = await response.text().catch(() => '');
    throw new Error(fallback || `Agent request failed with HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary).trim();
        buffer = buffer.slice(boundary + 2);
        if (frame) {
          for (const event of parseSseFrame(frame)) {
            yield event;
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, '\n');
    const trailing = buffer.trim();
    if (trailing) {
      for (const event of parseSseFrame(trailing)) {
        yield event;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

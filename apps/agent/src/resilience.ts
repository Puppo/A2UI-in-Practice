import { performance } from 'node:perf_hooks';
import { createRunConfig, InMemoryRunner, StreamingMode, type Event } from '@google/adk';
import type { A2uiRequestProcessor, AgentToRendererMessage } from '@a2ui/agent';
import type { UserRole } from '@a2ui-ops/catalog';
import { createOpsAgent, getAgentMode } from './agent.js';
import { queryServiceHealth } from './data/ops-data.js';
import { buildHealthDataModelPatch, buildHealthTemplateSkeleton } from './templates.js';

export type GenerationStrategy = 'freeform' | 'template';

export interface TurnMetrics {
  strategy: GenerationStrategy;
  ttfcMs: number;
  totalMs: number;
  frameCount: number;
  retryAttempts: number;
  recoveredByRetry: boolean;
  usedFallback: boolean;
}

export type TurnOutputEvent =
  | { type: 'text'; text: string }
  | { type: 'a2ui'; messages: AgentToRendererMessage[] }
  | { type: 'retry'; attempt: number; reason: string }
  | { type: 'fallback'; reason: string; retryAttempts: number; summary: string }
  | { type: 'error'; message: string }
  | { type: 'done'; mode: string; role: UserRole; metrics: TurnMetrics };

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

async function runSingleAttempt(params: {
  prompt: string;
  role: UserRole;
  processor: A2uiRequestProcessor;
  shouldAbort: () => boolean;
  onEmit: (event: TurnOutputEvent) => void;
}): Promise<{ hadA2ui: boolean; schemaError?: string; textCollected: string }> {
  const agent = createOpsAgent(params.processor.promptSnippet, params.role);
  const runner = new InMemoryRunner({
    appName: 'cloud_ops_inspector',
    agent,
  });

  const a2uiStream = params.processor.openStream({ afterRejectedBlock: 'continue' });
  let sawPartialText = false;
  let hadA2ui = false;
  let schemaError: string | undefined;
  let textCollected = '';

  const processParts = (parts: ReturnType<typeof a2uiStream.feed>) => {
    for (const part of parts) {
      if (part.type === 'text') {
        textCollected += part.text;
        params.onEmit({ type: 'text', text: part.text });
      } else if (part.type === 'a2ui') {
        hadA2ui = true;
        params.onEmit({ type: 'a2ui', messages: enableSendDataModel(part.a2ui) });
      } else if (part.type === 'error') {
        schemaError = part.error.message;
      }
    }
  };

  try {
    for await (const event of runner.runEphemeral({
      userId: `ops-${params.role}`,
      newMessage: {
        role: 'user',
        parts: [{ text: params.prompt }],
      },
      runConfig: createRunConfig({
        streamingMode: StreamingMode.SSE,
      }),
    })) {
      if (params.shouldAbort()) break;
      if (event.errorMessage) {
        schemaError = event.errorMessage;
        continue;
      }

      const chunk = extractTextFromEvent(event);
      if (!chunk) {
        if (!event.partial) sawPartialText = false;
        continue;
      }

      if (event.partial) {
        sawPartialText = true;
        processParts(a2uiStream.feed(chunk));
      } else if (!sawPartialText) {
        processParts(a2uiStream.feed(chunk));
      } else {
        sawPartialText = false;
      }
    }

    if (!params.shouldAbort()) {
      processParts(a2uiStream.close());
    }
  } finally {
    await runner.close();
  }

  return { hadA2ui, schemaError, textCollected };
}

/**
 * Executes a resilient A2UI generation turn:
 * - In `template` mode (for health queries), emits the pre-validated component tree immediately
 *   and patches only the Data Model for minimal Time to First Component (TTFC).
 * - In `freeform` mode, streams validated A2UI Express and runs a targeted self-correction retry
 *   when schema compilation fails, falling back gracefully if retries are exhausted.
 */
export async function runResilientA2uiTurn(params: {
  prompt: string;
  role: UserRole;
  strategy: GenerationStrategy;
  processor: A2uiRequestProcessor;
  maxRetries?: number;
  shouldAbort?: () => boolean;
  onEmit: (event: TurnOutputEvent) => void;
}): Promise<TurnMetrics> {
  const startedAt = performance.now();
  const maxRetries = params.maxRetries ?? 1;
  const shouldAbort = params.shouldAbort ?? (() => false);

  let ttfcMs = -1;
  let frameCount = 0;
  let retryAttempts = 0;
  let recoveredByRetry = false;
  let usedFallback = false;

  const emitTracked = (event: TurnOutputEvent) => {
    if (event.type === 'a2ui') {
      frameCount++;
      if (ttfcMs < 0) {
        ttfcMs = Math.round((performance.now() - startedAt) * 10) / 10;
      }
    }
    params.onEmit(event);
  };

  // Pre-structured template path: emit layout instantly, populate Data Model only.
  const isHealthIntent =
    params.strategy === 'template' &&
    !params.prompt.toLowerCase().includes('malformed') &&
    !params.prompt.toLowerCase().includes('incident') &&
    !params.prompt.toLowerCase().includes('mitigate');

  if (isHealthIntent) {
    emitTracked({
      type: 'text',
      text: 'Loaded pre-structured health template; populating live production metrics via Data Model patches.',
    });
    emitTracked({ type: 'a2ui', messages: buildHealthTemplateSkeleton('main') });
    const services = queryServiceHealth();
    emitTracked({ type: 'a2ui', messages: buildHealthDataModelPatch(services, 'main') });

    const totalMs = Math.round((performance.now() - startedAt) * 10) / 10;
    const metrics: TurnMetrics = {
      strategy: 'template',
      ttfcMs: ttfcMs < 0 ? totalMs : ttfcMs,
      totalMs,
      frameCount,
      retryAttempts: 0,
      recoveredByRetry: false,
      usedFallback: false,
    };
    emitTracked({ type: 'done', mode: getAgentMode(), role: params.role, metrics });
    return metrics;
  }

  // Free-form generation with targeted self-correction retry.
  let currentPrompt = params.prompt;
  let lastError: string | undefined;
  let lastText = '';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (shouldAbort()) break;

    const result = await runSingleAttempt({
      prompt: currentPrompt,
      role: params.role,
      processor: params.processor,
      shouldAbort,
      onEmit: emitTracked,
    });

    lastText = result.textCollected || lastText;

    if (!result.schemaError) {
      if (attempt > 0 && result.hadA2ui) {
        recoveredByRetry = true;
      }
      lastError = undefined;
      break;
    }

    lastError = result.schemaError;
    if (attempt < maxRetries) {
      retryAttempts++;
      emitTracked({ type: 'retry', attempt: retryAttempts, reason: lastError });
      currentPrompt = `SELF_CORRECTION_RETRY: Your previous A2UI block failed validation with: "${lastError}". Original request: "${params.prompt}". Emit ONLY a valid <a2ui>...</a2ui> block using allowed catalog components.`;
    }
  }

  if (lastError && !shouldAbort()) {
    usedFallback = true;
    emitTracked({
      type: 'fallback',
      reason: lastError,
      retryAttempts,
      summary:
        lastText.trim() ||
        'The agent could not produce a schema-valid UI after retrying. Operational data remains intact; retry or inspect the raw error details.',
    });
  }

  const totalMs = Math.round((performance.now() - startedAt) * 10) / 10;
  const metrics: TurnMetrics = {
    strategy: params.strategy,
    ttfcMs: ttfcMs < 0 ? totalMs : ttfcMs,
    totalMs,
    frameCount,
    retryAttempts,
    recoveredByRetry,
    usedFallback,
  };

  if (!shouldAbort()) {
    emitTracked({ type: 'done', mode: getAgentMode(), role: params.role, metrics });
  }
  return metrics;
}

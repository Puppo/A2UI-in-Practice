import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageProcessor, type ProcessableMessage } from '@a2ui/web_core';
import { MarkdownContext, type ReactCatalogComponent } from '@a2ui/react';
import { renderMarkdown } from '@a2ui/markdown-it';
import type { UserRole } from '@a2ui-ops/catalog';
import { opsCatalog } from './catalog';
import { streamChat, type GenerationStrategy } from './lib/stream-chat';
import { SurfaceTurn, type InspectorTurn } from './components/SurfaceTurn';

const QUICK_PROMPTS = [
  'Check production service health',
  'Inspect payment incident',
  'Mitigate payments-worker incident',
];

export default function App() {
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<InspectorTurn[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [agentMode, setAgentMode] = useState<string>('unknown');
  const [identity, setIdentity] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole>('operator');
  const [strategy, setStrategy] = useState<GenerationStrategy>('freeform');
  const abortRef = useRef<AbortController | null>(null);
  const turnsRef = useRef<InspectorTurn[]>([]);
  turnsRef.current = turns;

  useEffect(() => {
    fetch('/health')
      .then((res) => (res.ok ? res.json() : null))
      .then(async (data: { mode?: string; bffAuthMode?: string } | null) => {
        if (data?.bffAuthMode === 'iam') {
          const response = await fetch('/api/me');
          if (!response.ok) throw new Error('Session unavailable');
          const user: { email: string; role: UserRole } = await response.json();
          setIdentity(user.email);
          setRole(user.role);
        } else if (data?.mode) {
          setIdentity('demo');
        }
        if (data?.mode) setAgentMode(data.mode);
      })
      .catch(() => {
        setAgentMode('offline');
      });

    return () => {
      abortRef.current?.abort();
      for (const turn of turnsRef.current) {
        turn.processor.dispose();
      }
    };
  }, []);

  async function dispatchAction(
    turnId: string,
    processor: MessageProcessor<ReactCatalogComponent>,
    action: { name: string; context?: Record<string, unknown>; surfaceId?: string },
  ) {
    const surfaceId = action.surfaceId ?? 'main';
    const dataModel = processor.getRendererDataModel('1.0');

    try {
      const response = await fetch('/api/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ops-Role': role,
        },
        body: JSON.stringify({
          surfaceId,
          action: { name: action.name, context: action.context },
          dataModel,
        }),
      });

      const payload = (await response.json()) as {
        messages?: ProcessableMessage[];
        error?: string;
      };

      if (!response.ok || !payload.messages) {
        throw new Error(payload.error ?? `Action failed with HTTP ${response.status}`);
      }

      // Apply ONLY updateDataModel patches — the existing component tree stays mounted in place.
      const errors = processor.processMessagesWithErrors(payload.messages);
      const errorMessage = errors
        .map((entry) => entry.error.message)
        .filter(Boolean)
        .join('; ');

      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                frames: [...t.frames, payload.messages!],
                error: errorMessage || undefined,
              }
            : t,
        ),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Action dispatch failed.';
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, error: message } : t)),
      );
    }
  }

  async function runPrompt(rawPrompt: string, clearInput = false) {
    const trimmed = rawPrompt.trim();
    if (!trimmed || isStreaming) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const turnId = crypto.randomUUID();
    const processor = new MessageProcessor<ReactCatalogComponent>([opsCatalog], (action) => {
      void dispatchAction(turnId, processor, {
        name: action.name,
        context: action.context,
        surfaceId: action.surfaceId,
      });
    });

    const capabilities = processor.getRendererCapabilities({ versions: ['1.0'] });

    const newTurn: InspectorTurn = {
      id: turnId,
      prompt: trimmed,
      leadText: '',
      processor,
      frames: [],
      streaming: true,
    };

    setTurns((prev) => [newTurn, ...prev]);
    if (clearInput) {
      setPrompt('');
    }
    setIsStreaming(true);

    try {
      for await (const event of streamChat({
        prompt: trimmed,
        rendererCapabilities: capabilities,
        role,
        strategy,
        signal: controller.signal,
      })) {
        if (event.type === 'text') {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId ? { ...t, leadText: `${t.leadText}${event.text}` } : t,
            ),
          );
        } else if (event.type === 'retry') {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    leadText: '',
                    retryNotice: `Self-correction retry #${event.attempt} triggered after schema error.`,
                  }
                : t,
            ),
          );
        } else if (event.type === 'fallback') {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    fallback: {
                      reason: event.reason,
                      retryAttempts: event.retryAttempts,
                      summary: event.summary,
                    },
                  }
                : t,
            ),
          );
        } else if (event.type === 'a2ui') {
          const errors = processor.processMessagesWithErrors(event.messages);
          const errorMessage = errors
            .map((entry) => entry.error.message)
            .filter(Boolean)
            .join('; ');
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    frames: [...t.frames, event.messages],
                    ...(errorMessage ? { error: errorMessage } : {}),
                  }
                : t,
            ),
          );
        } else if (event.type === 'error') {
          setTurns((prev) =>
            prev.map((t) => (t.id === turnId ? { ...t, error: event.message } : t)),
          );
        } else if (event.type === 'done') {
          setAgentMode(event.mode);
          if (event.metrics) {
            setTurns((prev) =>
              prev.map((t) => (t.id === turnId ? { ...t, metrics: event.metrics } : t)),
            );
          }
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : 'Stream failed.';
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, error: message } : t)),
        );
      }
    } finally {
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, streaming: false } : t)),
      );
      setIsStreaming(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void runPrompt(prompt, true);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1>Cloud Ops Inspector</h1>
          <p className="subtitle">
            Custom A2UI v1.0 Catalog (StatusCard, MetricTable, ActionForm) with Bidirectional State
          </p>
        </div>
        <div className="header-controls">
          <label className="role-switch">
            <span>Mode</span>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as GenerationStrategy)}
              disabled={isStreaming}
              aria-label="Generation strategy"
            >
              <option value="freeform">Free-form A2UI</option>
              <option value="template">Pre-structured template</option>
            </select>
          </label>
          {identity === 'demo' ? (
            <label className="role-switch">
              <span>Role</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                disabled={isStreaming}
                aria-label="Active RBAC role"
              >
                <option value="operator">operator (read + mitigate)</option>
                <option value="viewer">viewer (read-only)</option>
              </select>
            </label>
          ) : (
            <span className="mode-pill">{identity ? identity : 'Checking session…'}</span>
          )}
          <span className="mode-pill">agent: {agentMode}</span>
        </div>
      </header>

      <section className="prompt-bar">
        <form onSubmit={handleSubmit} className="prompt-form">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Inspect service health, payment incident, or mitigate payments-worker..."
            disabled={isStreaming}
            aria-label="Operational prompt"
          />
          <button type="submit" disabled={isStreaming || !prompt.trim()}>
            {isStreaming ? 'Streaming...' : 'Inspect'}
          </button>
        </form>

        <div className="quick-prompts">
          {QUICK_PROMPTS.map((example) => (
            <button
              key={example}
              type="button"
              className="chip"
              disabled={isStreaming}
              onClick={() => void runPrompt(example)}
            >
              {example}
            </button>
          ))}
        </div>
      </section>

      <MarkdownContext.Provider value={renderMarkdown}>
        <main className="turns-feed">
          {turns.length === 0 ? (
            <div className="empty-state">
              <p>
                Pick one of the prompts above to see our custom StatusCard, MetricTable, and
                ActionForm components bound to live JSON Pointer state.
              </p>
            </div>
          ) : (
            turns.map((turn) => (
              <SurfaceTurn key={turn.id} turn={turn} onRetryPrompt={(p) => void runPrompt(p)} />
            ))
          )}
        </main>
      </MarkdownContext.Provider>
    </div>
  );
}

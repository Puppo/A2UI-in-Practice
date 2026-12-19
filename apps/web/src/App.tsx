import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageProcessor } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { MarkdownContext, type ReactCatalogComponent } from '@a2ui/react';
import { renderMarkdown } from '@a2ui/markdown-it';
import { streamChat } from './lib/stream-chat';
import { SurfaceTurn, type InspectorTurn } from './components/SurfaceTurn';

const QUICK_PROMPTS = [
  'Check production service health',
  'Inspect payment incident',
];

export default function App() {
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<InspectorTurn[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [agentMode, setAgentMode] = useState<string>('unknown');
  const abortRef = useRef<AbortController | null>(null);
  const turnsRef = useRef<InspectorTurn[]>([]);
  turnsRef.current = turns;

  useEffect(() => {
    fetch('/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { mode?: string } | null) => {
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

  async function runPrompt(rawPrompt: string, clearInput = false) {
    const trimmed = rawPrompt.trim();
    if (!trimmed || isStreaming) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Each turn owns an isolated MessageProcessor so repeated `createSurface("main")`
    // messages from stateless chat turns never collide on surfaceId.
    const processor = new MessageProcessor<ReactCatalogComponent>([basicCatalog]);
    const capabilities = processor.getRendererCapabilities({ versions: ['1.0'] });
    const turnId = crypto.randomUUID();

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
        signal: controller.signal,
      })) {
        if (event.type === 'text') {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId ? { ...t, leadText: `${t.leadText}${event.text}` } : t,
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
            Declarative Generative UI with A2UI v1.0 Basic Catalog, Google ADK, and React
          </p>
        </div>
        <span className="mode-pill">agent: {agentMode}</span>
      </header>

      <section className="prompt-bar">
        <form onSubmit={handleSubmit} className="prompt-form">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about production service health or an active incident..."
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
                Pick one of the prompts above to watch the agent compose distinct A2UI v1.0
                surfaces progressively, with zero LLM-generated HTML or JSX.
              </p>
            </div>
          ) : (
            turns.map((turn) => <SurfaceTurn key={turn.id} turn={turn} />)
          )}
        </main>
      </MarkdownContext.Provider>
    </div>
  );
}

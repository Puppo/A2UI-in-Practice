import { useEffect, useState } from 'react';
import { A2uiSurface, type ReactCatalogComponent } from '@a2ui/react';
import type { MessageProcessor, ProcessableMessage, SurfaceModel } from '@a2ui/web_core';
import type { TurnMetrics } from '../lib/stream-chat';
import { SurfaceErrorBoundary } from './SurfaceErrorBoundary';

export interface FallbackInfo {
  reason: string;
  retryAttempts: number;
  summary: string;
}

export interface InspectorTurn {
  id: string;
  prompt: string;
  leadText: string;
  processor: MessageProcessor<ReactCatalogComponent>;
  frames: ProcessableMessage[][];
  streaming: boolean;
  retryNotice?: string;
  fallback?: FallbackInfo;
  metrics?: TurnMetrics;
  error?: string;
}

interface SurfaceTurnProps {
  turn: InspectorTurn;
  onRetryPrompt?: (prompt: string) => void;
}

export function SurfaceTurn({ turn, onRetryPrompt }: SurfaceTurnProps) {
  const [surfaces, setSurfaces] = useState<SurfaceModel<ReactCatalogComponent>[]>(() =>
    Array.from(turn.processor.model.surfacesMap.values()),
  );
  const [showWireLog, setShowWireLog] = useState(false);

  useEffect(() => {
    const sync = () => {
      setSurfaces(Array.from(turn.processor.model.surfacesMap.values()));
    };
    sync();

    const createdSub = turn.processor.onSurfaceCreated(sync);
    const deletedSub = turn.processor.onSurfaceDeleted(sync);

    return () => {
      createdSub.unsubscribe();
      deletedSub.unsubscribe();
    };
  }, [turn.processor]);

  return (
    <article className="turn-card">
      <header className="turn-header">
        <span className="turn-prompt">{turn.prompt}</span>
        <div className="turn-badges">
          {turn.streaming && <span className="badge badge-live">Streaming</span>}
          {turn.metrics && (
            <span className="badge badge-metric" data-testid="ttfc-badge">
              {turn.metrics.strategy} • First server frame {turn.metrics.ttfcMs === null ? 'unavailable' : `${turn.metrics.ttfcMs} ms`}
            </span>
          )}
          <button
            type="button"
            className="wire-toggle"
            onClick={() => setShowWireLog((prev) => !prev)}
          >
            {turn.frames.length} A2UI {turn.frames.length === 1 ? 'frame' : 'frames'}
          </button>
        </div>
      </header>

      {!turn.fallback && turn.leadText && <p className="turn-lead">{turn.leadText}</p>}

      {turn.retryNotice && (
        <div className="turn-retry" role="status">
          {turn.retryNotice}
        </div>
      )}

      {turn.error && (
        <div className="turn-error" role="alert">
          {turn.error}
        </div>
      )}

      {turn.fallback ? (
        <section className="fallback-card" role="alert" aria-label="Graceful fallback view">
          <h3>Graceful fallback active</h3>
          <p>{turn.fallback.summary}</p>
          <p className="fallback-detail">
            Validation failed after {turn.fallback.retryAttempts} self-correction{' '}
            {turn.fallback.retryAttempts === 1 ? 'retry' : 'retries'}: {turn.fallback.reason}
          </p>
          {onRetryPrompt && (
            <button
              type="button"
              className="chip"
              onClick={() => onRetryPrompt(turn.prompt)}
            >
              Retry prompt
            </button>
          )}
        </section>
      ) : (
        <div className="surface-stage">
          <SurfaceErrorBoundary
            onRetry={onRetryPrompt ? () => onRetryPrompt(turn.prompt) : undefined}
          >
            {surfaces.map((surface) => (
              <A2uiSurface key={surface.id} surface={surface} />
            ))}
          </SurfaceErrorBoundary>
        </div>
      )}

      {showWireLog && (
        <pre className="wire-log">
          {turn.frames
            .map((batch, index) => `// Frame #${index + 1}\n${JSON.stringify(batch, null, 2)}`)
            .join('\n\n')}
        </pre>
      )}
    </article>
  );
}

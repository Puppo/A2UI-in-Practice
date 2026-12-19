import { useEffect, useState } from 'react';
import { A2uiSurface, MarkdownContext, type ReactCatalogComponent } from '@a2ui/react';
import { renderMarkdown } from '@a2ui/markdown-it';
import type { MessageProcessor, ProcessableMessage, SurfaceModel } from '@a2ui/web_core';

export interface InspectorTurn {
  id: string;
  prompt: string;
  leadText: string;
  processor: MessageProcessor<ReactCatalogComponent>;
  frames: ProcessableMessage[][];
  streaming: boolean;
  error?: string;
}

interface SurfaceTurnProps {
  turn: InspectorTurn;
}

export function SurfaceTurn({ turn }: SurfaceTurnProps) {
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
          <button
            type="button"
            className="wire-toggle"
            onClick={() => setShowWireLog((prev) => !prev)}
          >
            {turn.frames.length} A2UI {turn.frames.length === 1 ? 'frame' : 'frames'}
          </button>
        </div>
      </header>

      {turn.leadText && <p className="turn-lead">{turn.leadText}</p>}

      {turn.error && (
        <div className="turn-error" role="alert">
          {turn.error}
        </div>
      )}

      <div className="surface-stage">
        <MarkdownContext.Provider value={renderMarkdown}>
          {surfaces.map((surface) => (
            <A2uiSurface key={surface.id} surface={surface} />
          ))}
        </MarkdownContext.Provider>
      </div>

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

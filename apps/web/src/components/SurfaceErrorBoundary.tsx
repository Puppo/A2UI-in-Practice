import { Component, type ErrorInfo, type ReactNode } from 'react';

interface SurfaceErrorBoundaryProps {
  children: ReactNode;
  onRetry?: () => void;
}

interface SurfaceErrorBoundaryState {
  error: Error | null;
}

export class SurfaceErrorBoundary extends Component<
  SurfaceErrorBoundaryProps,
  SurfaceErrorBoundaryState
> {
  state: SurfaceErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): SurfaceErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[a2ui] Surface render error:', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="fallback-card" role="alert">
          <h3>Unable to render generated surface</h3>
          <p>{this.state.error.message}</p>
          {this.props.onRetry && (
            <button
              type="button"
              className="chip"
              onClick={() => {
                this.setState({ error: null });
                this.props.onRetry?.();
              }}
            >
              Retry prompt
            </button>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}

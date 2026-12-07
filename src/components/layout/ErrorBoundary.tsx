import React from 'react';
import { es } from '../../i18n/es';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset?: () => void },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; onReset?: () => void }) {
    super(props);
    this.state = { hasError: false, message: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || null,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary capturó una excepción:', error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-canvas text-ink flex items-center justify-center px-4 sm:px-6 py-12 sm:py-16">
          <div className="max-w-lg w-full border border-hairline bg-surface p-5 sm:p-8">
            <p className="text-xs uppercase tracking-widest text-ink-muted">
              {es.meta.shortWordmark}
            </p>
            <h1 className="mt-3 font-serif text-2xl sm:text-3xl font-semibold text-ink">
              {es.errors.boundaryTitle}
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-ink-muted">
              {es.errors.boundaryBody}
            </p>
            {this.state.message && (
              <p className="mt-4 border border-hairline bg-surface-muted px-4 py-3 font-mono text-xs text-ink-muted break-words">
                {this.state.message}
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={this.handleReset}
                className="px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-normal sm:whitespace-nowrap text-center"
              >
                {es.errors.retryAction}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

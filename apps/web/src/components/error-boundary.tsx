import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from './states';

interface Props {
  children: ReactNode;
  /** Changing this resets the boundary (e.g. switching tabs). */
  resetKey?: string;
}

interface State {
  error: Error | null;
}

/** Catches rendering errors in one area so the rest of the dashboard keeps working. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidUpdate(previous: Props): void {
    if (previous.resetKey !== this.props.resetKey && this.state.error)
      this.setState({ error: null });
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Visible in the browser console for debugging; the user sees a friendly message.
    // eslint-disable-next-line no-console -- the only diagnostics channel for render crashes
    console.error('Dashboard section crashed', error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <ErrorState
          error={
            new Error('This section could not be displayed. Reload the page or try another tab.')
          }
          onRetry={() => this.setState({ error: null })}
        />
      );
    }
    return this.props.children;
  }
}

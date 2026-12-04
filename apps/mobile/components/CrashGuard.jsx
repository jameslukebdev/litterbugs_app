import { Component } from 'react';
import { captureGuardedError } from '../lib/analytics';

// Catches a render error in its children so one broken component cannot close the
// whole app (in a release build an uncaught render error aborts the process).
// The error is still reported to PostHog error tracking.
//
// - `name` labels the guard in error tracking.
// - `fallback` is what to show instead: an element, a function ({ error, reset }),
//   or nothing (the default renders null).
// - `resetKey`: when it changes, the guard clears the error and renders its children
//   again (for example, a different report was opened).
// - `onCatch(error)` runs after the error is recorded.
export default class CrashGuard extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, resetKey: props.resetKey };
    this.reset = () => this.setState({ error: null });
  }

  static getDerivedStateFromError(error) {
    return { error: error ?? new Error('Unknown render error') };
  }

  static getDerivedStateFromProps(props, state) {
    if (props.resetKey === state.resetKey) return null;
    return { resetKey: props.resetKey, error: null };
  }

  componentDidCatch(error, info) {
    captureGuardedError(error, { guard: this.props.name, componentStack: info?.componentStack });
    try { this.props.onCatch?.(error); } catch { /* A failing handler must not re-throw. */ }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children ?? null;
    const { fallback } = this.props;
    if (typeof fallback === 'function') return fallback({ error, reset: this.reset });
    return fallback ?? null;
  }
}

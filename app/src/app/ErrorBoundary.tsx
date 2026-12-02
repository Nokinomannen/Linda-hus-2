import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props { children: ReactNode; /** a new value clears the error, e.g. the current path */ resetKey?: string }
interface State { error: Error | null; resetKey?: string }

/** A page that failed to load after a new version was published asks for files that no longer exist. */
const isStaleChunk = (e: Error) => /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(e.message)

/** Catches what a route throws while drawing, so one broken page never blanks the whole app. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.resetKey ? { error: null, resetKey: props.resetKey } : null
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Route failed', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const stale = isStaleChunk(error)
    return (
      <div className="page route-error" role="alert">
        <h1>{stale ? 'Sidan har uppdaterats' : 'Något gick fel'}</h1>
        <p className="lead">
          {stale
            ? 'Det finns en nyare version. Ladda om sidan så kommer du rätt.'
            : 'Den här sidan kunde inte visas. Det du har sparat finns kvar. Prova igen, eller ladda om sidan.'}
        </p>
        <div className="route-error-actions">
          {!stale && <button className="primary" onClick={() => this.setState({ error: null })}>Försök igen</button>}
          <button className={stale ? 'primary' : undefined} onClick={() => window.location.reload()}>Ladda om sidan</button>
        </div>
        {!stale && <p className="muted">Teknisk information: {error.message}</p>}
      </div>
    )
  }
}

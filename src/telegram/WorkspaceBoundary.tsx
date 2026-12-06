import { Component, type ReactNode } from 'react'

export class WorkspaceBoundary extends Component<{ children: ReactNode; onBack: () => void }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  render() {
    if (!this.state.failed) return this.props.children
    return <main className="loading">
      <h1>Couldn’t open Telegram</h1>
      <p role="alert">Check your connection and reload to reopen the workspace.</p>
      <button className="button primary" onClick={() => window.location.reload()}>Reload Limitless</button>
      <button className="button" onClick={this.props.onBack}>Local library</button>
    </main>
  }
}

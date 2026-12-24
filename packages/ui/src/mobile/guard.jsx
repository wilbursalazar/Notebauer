import React from 'react';
import { forgetPlace } from './resume.js';

/** Something went wrong while drawing: say so, with a way on, instead of a blank page. */
export class Guard extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="m-app m-welcome" role="alert">
      <p>Notebauer ran into a problem.</p>
      <p className="m-secondary">Your cards are safe, and anything not saved yet is kept on this device.</p>
      <button className="m-prominent" onClick={() => { forgetPlace(); location.reload(); }}>Try Again</button>
      <p className="m-secondary">{String(this.state.error?.message ?? this.state.error)}</p>
    </main>;
  }
}

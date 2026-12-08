import { Component } from 'react';

// Keeps one broken screen from taking down the app (and any recording in it).
export default class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Screen crashed:', error, info); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="o-page">
        <div className="o-callout bad" role="alert">
          <div className="body">
            <b>This screen hit an error</b>
            <div className="o-muted" style={{ margin: '4px 0 10px' }}>
              Any recording in progress keeps running. {String(this.state.error?.message || this.state.error)}
            </div>
            <button className="o-btn sm" onClick={() => this.setState({ error: null })}>Try again</button>
          </div>
        </div>
      </div>
    );
  }
}

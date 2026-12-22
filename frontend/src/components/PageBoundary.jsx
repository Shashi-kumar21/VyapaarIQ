import { Component, Suspense } from 'react'
import { ErrorBox, Loading } from './ui.jsx'

/**
 * Around the routed page: a spinner while its chunk downloads, and an error with a reload button if
 * it cannot be fetched (offline, or a tab opened before a redeploy). The menu stays usable: Layout
 * gives this a key per path, so going to another page clears the error.
 */
export default class PageBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorBox error={new Error('This page could not be loaded. Check your connection and try again; if the app was just updated, this loads the new version.')}
                  onRetry={() => window.location.reload()} />
      )
    }
    return <Suspense fallback={<Loading label="Loading page…" />}>{this.props.children}</Suspense>
  }
}

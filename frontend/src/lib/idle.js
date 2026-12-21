/** Run `fn` once, after the page has loaded and the browser is idle. Returns a cancel function. */
export function whenIdle(fn, view = window) {
  let cancelled = false
  const run = () => {
    if (!cancelled) fn()
  }
  // Safari has no requestIdleCallback
  const schedule = () => (view.requestIdleCallback ? view.requestIdleCallback(run) : view.setTimeout(run, 1000))
  if (view.document.readyState === 'complete') schedule()
  else view.addEventListener('load', schedule, { once: true })
  return () => {
    cancelled = true
    view.removeEventListener('load', schedule)
  }
}

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { lazy } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { whenIdle } from '../lib/idle.js'
import Layout from './Layout.jsx'

vi.mock('../lib/api.js', () => ({ api: { health: () => Promise.resolve({ extractor: 'fixture', today: '2026-11-23' }) } }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const app = (Page) => render(
  <MemoryRouter initialEntries={['/slow']}>
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<p>home page</p>} />
        <Route path="slow" element={<Page />} />
        <Route path="links" element={<Link to="/">x</Link>} />
      </Route>
    </Routes>
  </MemoryRouter>,
)

describe('PageBoundary', () => {
  it('keeps the menu and shows a spinner until the page chunk arrives', async () => {
    let arrive
    app(lazy(() => new Promise((r) => { arrive = () => r({ default: () => <p>slow page</p> }) })))
    expect(screen.getByText('Loading page…')).toBeTruthy()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy()
    arrive()
    expect(await screen.findByText('slow page')).toBeTruthy()
  })

  it('offers a reload when the chunk cannot be fetched, and other pages still open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}) // React logs the caught error
    app(lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))))
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be loaded/)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: /Dashboard/ }))
    expect(await screen.findByText('home page')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('whenIdle', () => {
  const view = (readyState, extra = {}) => Object.assign(new EventTarget(), { document: { readyState }, ...extra })

  it('waits for load, then for idle', () => {
    const fn = vi.fn()
    const v = view('loading', { requestIdleCallback: (cb) => cb() })
    whenIdle(fn, v)
    expect(fn).not.toHaveBeenCalled()
    v.dispatchEvent(new Event('load'))
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('falls back to a timer without requestIdleCallback, and can be cancelled', () => {
    const fn = vi.fn()
    let timer
    const v = view('complete', { setTimeout: (cb) => { timer = cb } })
    whenIdle(fn, v)()
    timer()
    expect(fn).not.toHaveBeenCalled()
    whenIdle(fn, v)
    timer()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

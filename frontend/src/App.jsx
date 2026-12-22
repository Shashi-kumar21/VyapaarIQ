import { lazy, useEffect } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import Layout from './components/Layout.jsx'
import Dashboard from './pages/Dashboard.jsx'
import NotFound from './pages/NotFound.jsx'
import { whenIdle } from './lib/idle.js'

// One chunk per page (T6.13), so the first screen does not wait for the others. The Dashboard is
// the landing page and stays in the main bundle.
const PAGES = {
  InvoiceDetail: () => import('./pages/InvoiceDetail.jsx'),
  NewPackage: () => import('./pages/NewPackage.jsx'),
  Buyers: () => import('./pages/Buyers.jsx'),
  HowItWorks: () => import('./pages/HowItWorks.jsx'),
}
const InvoiceDetail = lazy(PAGES.InvoiceDetail)
const NewPackage = lazy(PAGES.NewPackage)
const Buyers = lazy(PAGES.Buyers)
const HowItWorks = lazy(PAGES.HowItWorks)

// The four pages of BUILD_SPEC §13, plus How it works (D-43).
export default function App() {
  // Fetch the other pages once the first one has settled, so opening them costs no round trip.
  // A failure here is harmless: the page's own import tries again when it is opened.
  useEffect(() => whenIdle(() => Object.values(PAGES).forEach((load) => load().catch(() => {}))), [])
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="packages/new" element={<NewPackage />} />
          <Route path="invoices/:id" element={<InvoiceDetail />} />
          <Route path="buyers" element={<Buyers />} />
          <Route path="how-it-works" element={<HowItWorks />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

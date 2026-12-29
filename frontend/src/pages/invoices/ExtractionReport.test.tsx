import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ExtractionReport } from './ExtractionReport'

afterEach(cleanup)

it('shows validation issues without scores after a successful fallback', () => {
  render(<ExtractionReport attempts={[
    { provider: 'RapidOCR', outcome: 'fallback', threshold: null,
      scores: { invoice_no: 0.62 }, problems: { invoice_no: ['Below the local minimum.'] } },
    { provider: 'Gemini', outcome: 'passed', threshold: 0.85,
      scores: { invoice_no: 0.98 }, problems: {} },
  ]} />)
  expect(screen.queryByText(/%/)).toBeNull()
  expect(screen.getByText('Needs review')).toBeVisible()
  expect(screen.getByText('Below the local minimum.')).toBeVisible()
  expect(screen.getByText('Checks passed')).toBeVisible()
  expect(screen.getByText('2. Veriagent')).toBeVisible()
  expect(screen.queryByText(/Gemini/)).toBeNull()
  expect(screen.getByText(/Veriagent was called/)).toBeVisible()
})

it('distinguishes review from a call to Veriagent', () => {
  render(<ExtractionReport attempts={[
    { provider: 'Docling', outcome: 'review', threshold: null,
      scores: {}, problems: { document: ['Unsupported discount'] } },
  ]} />)
  expect(screen.getByText('Veriagent was not called.')).toBeVisible()
  expect(screen.getByText('Unsupported discount')).toBeVisible()
})

it('hides Docling scores and thresholds embedded in saved validation messages', () => {
  render(<ExtractionReport attempts={[{
    provider: 'Docling', outcome: 'review', threshold: 0.85,
    scores: { invoice_no: 0.62, totals: 0.99 },
    problems: { invoice_no: ['Recognition score 62.0% is below the local 90% minimum.'] },
  }]} />)
  expect(screen.queryByText(/%/)).toBeNull()
  expect(screen.getByText('The field could not be read reliably.')).toBeVisible()
  expect(screen.getByText('No issues flagged')).toBeVisible()
})

it('omits the report for older invoices', () => {
  expect(render(<ExtractionReport />).container).toBeEmptyDOMElement()
})


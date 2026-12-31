import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { apiFetch, uploadInvoice } from '@/lib/api'
import type { Invoice, MatchResult } from '@/lib/types'
import { MatchCard } from './MatchCard'
import { UploadInvoicePage } from './UploadInvoicePage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn(), uploadInvoice: vi.fn(), getInvoice: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

function renderUpload(used: number) {
  vi.mocked(apiFetch).mockResolvedValue({ used, limit: 2, can_manage: false })
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><UploadInvoicePage /></MemoryRouter>
  </QueryClientProvider>)
}

it('keeps the picker disabled when the allowance is exhausted', async () => {
  renderUpload(2)
  expect(await screen.findByText(/Upload limit reached/)).toBeVisible()
  expect(screen.getByRole('button', { name: /Choose file/ })).toBeDisabled()
  expect(uploadInvoice).not.toHaveBeenCalled()
})

it('rejects invalid drops and waits for confirmation before uploading a PDF', async () => {
  const user = userEvent.setup()
  renderUpload(0)
  await screen.findByText('0 of 2 uploads used')
  const drop = screen.getByRole('button', { name: /Choose file/ })
  fireEvent.drop(drop, { dataTransfer: { files: [new File([], 'bad.txt', { type: 'text/plain' })] } })
  expect(screen.getByRole('alert')).toHaveTextContent('Upload a PDF, PNG or JPEG file.')
  const pdf = new File(['invoice'], 'order.pdf', { type: 'application/pdf' })
  fireEvent.drop(drop, { dataTransfer: { files: [pdf] } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(uploadInvoice).not.toHaveBeenCalled()
  vi.mocked(uploadInvoice).mockRejectedValue(new Error('Upload failed'))
  await user.click(screen.getByRole('button', { name: 'Upload' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Upload failed')
  expect(vi.mocked(uploadInvoice).mock.calls[0][0]).toBe(pdf)
  await user.click(screen.getByRole('button', { name: 'Remove file' }))
  expect(screen.queryByText('order.pdf')).toBeNull()
})

it('preserves the server-calculated difference, PO link and line discrepancy', () => {
  const match: MatchResult = {
    matched_po: 'PO-42', supplier_id: 'A', matched_without_po_number: false,
    correct_amount_paise: 11800, difference_paise: 11800,
    issues: [{ kind: 'quantity', line: 1, message: 'Only one received' }],
    per_line: [{
      line: 1, name: 'Spur gear', po_line_id: '1', po_item_name: null, unit: 'Nos',
      billed_qty: '2', received_qty: '1', already_billed_qty: '0', available_qty: '1',
      billed_unit_price_paise: 10000, po_unit_price_paise: 10000,
      billed_tax_rate: '18', po_tax_rate: '18', billed_amount_paise: 20000,
      correct_amount_paise: 10000, issue: 'Only one received',
    }],
  }
  const inv = { match_result: match, extracted: { total_paise: 23600 } } as Invoice
  render(<MemoryRouter><MatchCard inv={inv} /></MemoryRouter>)
  expect(screen.getByRole('link', { name: 'PO-42' })).toHaveAttribute('href', '/purchase-orders/PO-42')
  expect(screen.getByText('+₹118.00')).toBeVisible()
  expect(screen.getByText('₹236.00')).toBeVisible()
  expect(screen.getByText('Only one received')).toBeVisible()
  expect(screen.queryByText(/all match/)).toBeNull()
})

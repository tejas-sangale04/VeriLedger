import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import { LandingPage } from './LandingPage'

afterEach(cleanup)

it('shows the original invoice hero and device preview', () => {
  render(<MemoryRouter><LandingPage /></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Invoice checks\s*made simple/)
  expect(screen.getByRole('img', { name: /Example invoice/ })).toBeVisible()
  expect(screen.getByText('Duplicate detection')).toBeVisible()
})

it('keeps registration, sign in, privacy and terms accessible', () => {
  render(<MemoryRouter><LandingPage /></MemoryRouter>)
  for (const [name, href] of Object.entries({
    'Sign in': '/login', 'Get started': '/signup', 'Privacy policy': '/privacy', 'Terms of use': '/terms',
  })) {
    for (const link of screen.getAllByRole('link', { name })) expect(link).toHaveAttribute('href', href)
  }
})

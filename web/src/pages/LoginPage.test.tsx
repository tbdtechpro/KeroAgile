import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('../api/client', () => ({ api: { login: vi.fn() }, setToken: vi.fn() }))

import LoginPage from './LoginPage'

test('the user ID box has the cursor when the sign-in page opens', () => {
  render(<LoginPage onLogin={() => {}} />)
  expect(document.activeElement).toBe(screen.getByPlaceholderText('User ID'))
})

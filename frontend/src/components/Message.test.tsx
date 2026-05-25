import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Message } from './Message'

describe('Message', () => {
  it('renders user content as plain text (no markdown)', () => {
    render(
      <Message
        message={{ id: '1', role: 'user', content: '**not bold**', status: 'done' }}
      />,
    )
    expect(screen.getByText('**not bold**')).toBeInTheDocument()
    expect(document.querySelector('strong')).toBeNull()
  })

  it('renders assistant content as markdown', () => {
    render(
      <Message
        message={{
          id: '2',
          role: 'assistant',
          content: 'Result: **bold** and a `code` snippet',
          status: 'done',
        }}
      />,
    )
    expect(screen.getByText('bold').tagName).toBe('STRONG')
    expect(screen.getByText('code').tagName).toBe('CODE')
  })

  it('shows error text when status is error', () => {
    render(
      <Message
        message={{
          id: '3',
          role: 'assistant',
          content: '',
          status: 'error',
          error: 'connection refused',
        }}
      />,
    )
    expect(screen.getByText(/connection refused/)).toBeInTheDocument()
  })
})

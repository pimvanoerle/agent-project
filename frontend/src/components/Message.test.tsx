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

  it('renders a download chip per file with name, size, href and download attr', () => {
    render(
      <Message
        message={{
          id: 'f1',
          role: 'assistant',
          content: 'Saved a file.',
          status: 'done',
          files: [
            { name: 'ai-news.csv', size: 2048, url: '/api/files/ai-news.csv' },
            { name: 'sources.json', size: 512, url: '/api/files/sources.json' },
          ],
        }}
      />,
    )

    const link1 = screen.getByRole('link', { name: /ai-news\.csv/ }) as HTMLAnchorElement
    expect(link1.getAttribute('href')).toBe('/api/files/ai-news.csv')
    expect(link1.getAttribute('download')).toBe('ai-news.csv')
    expect(link1).toHaveTextContent('2.0 KB')

    const link2 = screen.getByRole('link', { name: /sources\.json/ }) as HTMLAnchorElement
    expect(link2.getAttribute('href')).toBe('/api/files/sources.json')
    expect(link2).toHaveTextContent('0.5 KB')
  })

  it('does not render the download list when there are no files', () => {
    render(
      <Message
        message={{ id: 'n1', role: 'assistant', content: 'No files.', status: 'done' }}
      />,
    )
    expect(screen.queryByTestId('message-files')).toBeNull()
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

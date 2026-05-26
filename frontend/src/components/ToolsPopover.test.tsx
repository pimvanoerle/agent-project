import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToolsPopover } from './ToolsPopover'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => [
        {
          id: 'tavily',
          label: 'Tavily Web Search',
          description: 'Agent-friendly web search.',
          available: false,
          reason: 'TAVILY_API_KEY not set',
        },
        {
          id: 'github',
          label: 'GitHub',
          description: 'Repo + issue tools.',
          available: true,
        },
      ],
    })) as unknown as typeof fetch,
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ToolsPopover', () => {
  it('renders one row per server; unavailable rows show the reason and a disabled toggle', async () => {
    const user = userEvent.setup()
    render(<ToolsPopover enabled={[]} onChange={() => {}} />)

    await user.click(screen.getByRole('button', { name: 'Tools' }))

    expect(await screen.findByText('Tavily Web Search')).toBeInTheDocument()
    expect(screen.getByTestId('mcp-reason-tavily')).toHaveTextContent('TAVILY_API_KEY not set')

    const tavilyToggle = screen.getByRole('switch', { name: 'Tavily Web Search' })
    expect(tavilyToggle).toBeDisabled()

    const githubToggle = screen.getByRole('switch', { name: 'GitHub' })
    expect(githubToggle).not.toBeDisabled()
  })

  it('clicking an available toggle calls onChange with the new id added', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<ToolsPopover enabled={[]} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Tools' }))
    await waitFor(() => screen.getByRole('switch', { name: 'GitHub' }))

    await user.click(screen.getByRole('switch', { name: 'GitHub' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['github'])
  })

  it('clicking an already-enabled toggle removes it from the list', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<ToolsPopover enabled={['github']} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: /Tools/ }))
    await waitFor(() => screen.getByRole('switch', { name: 'GitHub' }))

    await user.click(screen.getByRole('switch', { name: 'GitHub' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith([])
  })
})

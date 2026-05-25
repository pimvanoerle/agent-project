import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Composer } from './Composer'

describe('Composer', () => {
  it('submits on Enter and clears the input', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Composer onSend={onSend} onStop={() => {}} isStreaming={false} />)

    const input = screen.getByLabelText('Command input') as HTMLTextAreaElement
    await user.type(input, 'run the thing')
    await user.keyboard('{Enter}')

    expect(onSend).toHaveBeenCalledWith('run the thing')
    expect(input.value).toBe('')
  })

  it('inserts a newline on Shift+Enter without submitting', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Composer onSend={onSend} onStop={() => {}} isStreaming={false} />)

    const input = screen.getByLabelText('Command input') as HTMLTextAreaElement
    await user.type(input, 'line one')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    await user.type(input, 'line two')

    expect(onSend).not.toHaveBeenCalled()
    expect(input.value).toBe('line one\nline two')
  })

  it('does not submit empty/whitespace input', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Composer onSend={onSend} onStop={() => {}} isStreaming={false} />)

    const input = screen.getByLabelText('Command input')
    await user.type(input, '   ')
    await user.keyboard('{Enter}')

    expect(onSend).not.toHaveBeenCalled()
  })

  it('shows Stop button while streaming and calls onStop', async () => {
    const user = userEvent.setup()
    const onStop = vi.fn()
    render(<Composer onSend={() => {}} onStop={onStop} isStreaming={true} />)

    const stop = screen.getByRole('button', { name: 'Stop' })
    await user.click(stop)

    expect(onStop).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  })
})

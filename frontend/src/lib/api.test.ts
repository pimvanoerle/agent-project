import { describe, it, expect, vi } from 'vitest'
import { mockStream } from './api'
import type { Message } from '../types'

const baseOpts = (overrides: Partial<Parameters<typeof mockStream>[0]> = {}) => {
  const history: Message[] = []
  return {
    prompt: 'hello',
    history,
    signal: new AbortController().signal,
    onToken: vi.fn(),
    onDone: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  }
}

describe('mockStream', () => {
  it('streams tokens then calls onDone', async () => {
    const opts = baseOpts()
    await mockStream(opts)

    expect(opts.onToken).toHaveBeenCalled()
    expect(opts.onDone).toHaveBeenCalledTimes(1)
    expect(opts.onError).not.toHaveBeenCalled()

    const tokenMock = opts.onToken as ReturnType<typeof vi.fn>
    const combined = tokenMock.mock.calls.map((c: unknown[]) => c[0]).join('')
    expect(combined).toContain('hello')
  })

  it('stops emitting tokens when aborted', async () => {
    const controller = new AbortController()
    const opts = baseOpts({ signal: controller.signal })

    const promise = mockStream(opts)
    // Abort almost immediately, before the first 40ms delay completes.
    controller.abort()
    await promise

    expect(opts.onDone).not.toHaveBeenCalled()
  })
})

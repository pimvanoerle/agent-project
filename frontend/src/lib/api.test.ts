import { describe, it, expect, vi } from 'vitest'
import { dispatch, mockStream } from './api'

function makeHandlers() {
  return {
    onSession: vi.fn(),
    onText: vi.fn(),
    onToolUse: vi.fn(),
    onFileWritten: vi.fn(),
    onResult: vi.fn(),
    onError: vi.fn(),
    onRawEvent: vi.fn(),
  }
}

describe('dispatch', () => {
  it('routes system event session_id to onSession', () => {
    const h = makeHandlers()
    dispatch('system', JSON.stringify({ subtype: 'init', session_id: 'abc-123' }), h)
    expect(h.onSession).toHaveBeenCalledExactlyOnceWith('abc-123')
  })

  it('ignores system event without a session_id', () => {
    const h = makeHandlers()
    dispatch('system', JSON.stringify({ subtype: 'init' }), h)
    expect(h.onSession).not.toHaveBeenCalled()
  })

  it('walks assistant content: text -> onText, tool_use -> onToolUse, in order', () => {
    const h = makeHandlers()
    const msg = {
      message: {
        content: [
          { type: 'text', text: 'hello ' },
          { type: 'tool_use', name: 'Bash', input: { command: 'ls' } },
          { type: 'text', text: 'world' },
        ],
      },
    }
    dispatch('assistant', JSON.stringify(msg), h)
    expect(h.onText).toHaveBeenNthCalledWith(1, 'hello ')
    expect(h.onText).toHaveBeenNthCalledWith(2, 'world')
    expect(h.onToolUse).toHaveBeenCalledExactlyOnceWith('Bash')
  })

  it('routes file_written event to onFileWritten', () => {
    const h = makeHandlers()
    const file = { name: 'ai-news.csv', size: 4096, url: '/api/files/ai-news.csv' }
    dispatch('file_written', JSON.stringify(file), h)
    expect(h.onFileWritten).toHaveBeenCalledExactlyOnceWith(file)
  })

  it('ignores file_written with missing fields', () => {
    const h = makeHandlers()
    dispatch('file_written', JSON.stringify({ name: 'x' }), h)
    expect(h.onFileWritten).not.toHaveBeenCalled()
  })

  it('routes result event to onResult', () => {
    const h = makeHandlers()
    dispatch('result', JSON.stringify({ subtype: 'success' }), h)
    expect(h.onResult).toHaveBeenCalledTimes(1)
  })

  it('routes error event to onError with the server message', () => {
    const h = makeHandlers()
    dispatch('error', JSON.stringify({ message: 'boom' }), h)
    expect(h.onError).toHaveBeenCalledExactlyOnceWith('boom')
  })

  it('done event is a no-op', () => {
    const h = makeHandlers()
    dispatch('done', '{}', h)
    expect(h.onSession).not.toHaveBeenCalled()
    expect(h.onText).not.toHaveBeenCalled()
    expect(h.onResult).not.toHaveBeenCalled()
    expect(h.onError).not.toHaveBeenCalled()
    expect(h.onFileWritten).not.toHaveBeenCalled()
  })

  it('swallows malformed JSON without throwing', () => {
    const h = makeHandlers()
    expect(() => dispatch('assistant', 'not json', h)).not.toThrow()
    expect(h.onText).not.toHaveBeenCalled()
  })
})

describe('mockStream', () => {
  it('emits session, tool use, text chunks, file, then result', async () => {
    const handlers = makeHandlers()
    await mockStream({
      text: 'hello',
      sessionId: null,
      enabledMcpServers: [],
      signal: new AbortController().signal,
      handlers,
    })

    expect(handlers.onSession).toHaveBeenCalledTimes(1)
    expect(handlers.onSession.mock.calls[0][0]).toMatch(/^mock-session-/)
    expect(handlers.onToolUse).toHaveBeenCalledWith('WebSearch')
    const combined = handlers.onText.mock.calls.map((c: unknown[]) => c[0] as string).join('')
    expect(combined).toContain('hello')
    expect(handlers.onFileWritten).toHaveBeenCalledTimes(1)
    expect(handlers.onFileWritten.mock.calls[0][0]).toMatchObject({
      name: 'mock-results.csv',
      url: '/api/files/mock-results.csv',
    })
    expect(handlers.onResult).toHaveBeenCalledTimes(1)
    expect(handlers.onError).not.toHaveBeenCalled()
  })

  it('also drives onRawEvent for every emitted event so the monitor sees activity', async () => {
    const handlers = makeHandlers()
    await mockStream({
      text: 'hi',
      sessionId: null,
      enabledMcpServers: [],
      signal: new AbortController().signal,
      handlers,
    })
    const eventNames = handlers.onRawEvent.mock.calls.map((c: unknown[]) => c[0] as string)
    expect(eventNames).toContain('session_info')
    expect(eventNames).toContain('system')
    expect(eventNames).toContain('assistant')
    expect(eventNames).toContain('file_written')
    expect(eventNames).toContain('result')
  })

  it('stops emitting when aborted', async () => {
    const controller = new AbortController()
    const handlers = makeHandlers()

    const promise = mockStream({
      text: 'hello',
      sessionId: null,
      enabledMcpServers: [],
      signal: controller.signal,
      handlers,
    })
    controller.abort()
    await promise

    expect(handlers.onResult).not.toHaveBeenCalled()
  })
})

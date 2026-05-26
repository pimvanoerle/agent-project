import { describe, it, expect } from 'vitest'
import { chipFor, summarizeLines } from './MonitorPanel'
import type { MonitorEvent } from '../state/monitor'

function ev(name: string, data: unknown): MonitorEvent {
  return { id: 1, ts: 0, name, data }
}

describe('summarizeLines', () => {
  it('session_info -> "session started" with MCP count', () => {
    expect(
      summarizeLines(
        ev('session_info', {
          model: 'claude-sonnet-4-6',
          activeMcpServers: ['tavily'],
        }),
      ),
    ).toEqual(['session started · model=claude-sonnet-4-6 · 1 MCP server connected'])
  })

  it('assistant produces one line per block, marking tool_use with the wrench glyph', () => {
    const lines = summarizeLines(
      ev('assistant', {
        message: {
          content: [
            { type: 'text', text: 'hello world' },
            { type: 'tool_use', name: 'Bash', input: { command: 'ls -la' } },
            { type: 'tool_use', name: 'Read', input: { file_path: '/tmp/x.txt' } },
          ],
        },
      }),
    )
    expect(lines).toEqual([
      'hello world',
      '🔧 Bash(command=ls -la)',
      '🔧 Read(file_path=/tmp/x.txt)',
    ])
  })

  it('user tool_result shows char count; tool_result with is_error shows ↳ error', () => {
    expect(
      summarizeLines(
        ev('user', {
          message: {
            content: [
              { type: 'tool_result', content: 'hello' },
              { type: 'tool_result', is_error: true, content: 'oops' },
            ],
          },
        }),
      ),
    ).toEqual(['↳ result · 5 chars', '↳ error'])
  })

  it('result success summary includes turns, cost, duration', () => {
    expect(
      summarizeLines(
        ev('result', {
          subtype: 'success',
          is_error: false,
          num_turns: 3,
          total_cost_usd: 0.0042,
          duration_ms: 1234,
        }),
      ),
    ).toEqual(['✓ done · 3 turns · $0.0042 · 1234ms'])
  })

  it('result with is_error shows ✗ error', () => {
    expect(
      summarizeLines(
        ev('result', { subtype: 'error_during_execution', is_error: true }),
      ),
    ).toEqual(['✗ error: error_during_execution'])
  })

  it('file_written summary is concise', () => {
    expect(
      summarizeLines(ev('file_written', { name: 'ai-news.csv', size: 519 })),
    ).toEqual(['📄 wrote ai-news.csv (519 bytes)'])
  })
})

describe('chipFor', () => {
  it('result with is_error uses red', () => {
    const c = chipFor(ev('result', { subtype: 'error_during_execution', is_error: true }))
    expect(c.bg).toContain('red')
  })

  it('successful result uses purple', () => {
    const c = chipFor(ev('result', { subtype: 'success', is_error: false }))
    expect(c.bg).toContain('purple')
  })

  it('file_written uses amber', () => {
    expect(chipFor(ev('file_written', {})).bg).toContain('amber')
  })

  it('unknown event names fall back to a gray chip with the name as the label', () => {
    const c = chipFor(ev('something_new', {}))
    expect(c.label).toBe('something_new')
    expect(c.bg).toContain('zinc')
  })
})

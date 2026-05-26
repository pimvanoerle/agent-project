import { describe, it, expect } from 'vitest'
import {
  MAX_EVENTS,
  initialMonitorState,
  monitorReducer,
  type MonitorState,
} from './monitor'

function applyEvent(state: MonitorState, name: string, data: unknown): MonitorState {
  return monitorReducer(state, {
    type: 'event',
    name,
    data: typeof data === 'string' ? data : JSON.stringify(data),
  })
}

describe('monitorReducer', () => {
  it('newQuery clears events and totals but preserves session', () => {
    let s = monitorReducer(initialMonitorState, { type: 'newQuery' })
    s = applyEvent(s, 'session_info', {
      model: 'm', cwd: '/c', activeMcpServers: ['tavily'], allowedTools: [],
    })
    s = applyEvent(s, 'result', { num_turns: 3, total_cost_usd: 0.05, usage: { input_tokens: 10, output_tokens: 5 } })
    expect(s.events.length).toBe(2)
    expect(s.totals.turns).toBe(3)

    const cleared = monitorReducer(s, { type: 'newQuery' })
    expect(cleared.events).toEqual([])
    expect(cleared.totals).toEqual({ turns: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 })
    expect(cleared.activeCount).toBe(0)
    expect(cleared.isActive).toBe(true)
    expect(cleared.session?.model).toBe('m')
    expect(cleared.session?.activeMcpServers).toEqual(['tavily'])
  })

  it('caps events at MAX_EVENTS, dropping oldest', () => {
    let s: MonitorState = initialMonitorState
    for (let i = 0; i < MAX_EVENTS + 25; i++) {
      s = applyEvent(s, 'system', { i })
    }
    expect(s.events.length).toBe(MAX_EVENTS)
    const firstData = s.events[0].data as { i: number }
    expect(firstData.i).toBe(25)
    const lastData = s.events[s.events.length - 1].data as { i: number }
    expect(lastData.i).toBe(MAX_EVENTS + 24)
  })

  it('session_info populates the session header', () => {
    const s = applyEvent(initialMonitorState, 'session_info', {
      model: 'claude-sonnet-4-6',
      cwd: '/tmp/agent-sandbox',
      activeMcpServers: ['tavily'],
      allowedTools: ['Read', 'mcp__tavily__*'],
    })
    expect(s.session).toEqual({
      model: 'claude-sonnet-4-6',
      cwd: '/tmp/agent-sandbox',
      activeMcpServers: ['tavily'],
      allowedTools: ['Read', 'mcp__tavily__*'],
      sessionId: null,
    })
  })

  it('system event later fills in sessionId without losing other session fields', () => {
    let s = applyEvent(initialMonitorState, 'session_info', {
      model: 'm', cwd: '/c', activeMcpServers: ['tavily'], allowedTools: [],
    })
    s = applyEvent(s, 'system', { subtype: 'init', session_id: 'abc-123' })
    expect(s.session?.sessionId).toBe('abc-123')
    expect(s.session?.model).toBe('m')
    expect(s.session?.activeMcpServers).toEqual(['tavily'])
  })

  it('system arriving before session_info still records sessionId', () => {
    const s = applyEvent(initialMonitorState, 'system', { subtype: 'init', session_id: 'xyz' })
    expect(s.session?.sessionId).toBe('xyz')
  })

  it('result event updates running totals from usage + cost', () => {
    let s = monitorReducer(initialMonitorState, { type: 'newQuery' })
    s = applyEvent(s, 'result', {
      num_turns: 4,
      total_cost_usd: 0.0123,
      usage: { input_tokens: 100, output_tokens: 50 },
    })
    expect(s.totals).toEqual({
      turns: 4,
      inputTokens: 100,
      outputTokens: 50,
      costUsd: 0.0123,
    })
  })

  it('malformed JSON is stored as the raw string instead of throwing', () => {
    const s = monitorReducer(initialMonitorState, {
      type: 'event',
      name: 'system',
      data: 'not json',
    })
    expect(s.events.length).toBe(1)
    expect(s.events[0].data).toBe('not json')
  })

  it('streamEnd sets isActive=false', () => {
    let s = monitorReducer(initialMonitorState, { type: 'newQuery' })
    expect(s.isActive).toBe(true)
    s = monitorReducer(s, { type: 'streamEnd' })
    expect(s.isActive).toBe(false)
  })
})

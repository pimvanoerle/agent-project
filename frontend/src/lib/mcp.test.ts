import { describe, it, expect, beforeEach } from 'vitest'
import { loadEnabledMcp, saveEnabledMcp } from './mcp'

beforeEach(() => {
  localStorage.clear()
})

describe('enabledMcp localStorage', () => {
  it('round-trips an array of ids', () => {
    saveEnabledMcp(['tavily', 'github'])
    expect(loadEnabledMcp()).toEqual(['tavily', 'github'])
  })

  it('returns an empty array when nothing is stored', () => {
    expect(loadEnabledMcp()).toEqual([])
  })

  it('returns an empty array when stored value is malformed JSON', () => {
    localStorage.setItem('enabledMcpServers', '{not json')
    expect(loadEnabledMcp()).toEqual([])
  })

  it('filters out non-string entries from a stored array', () => {
    localStorage.setItem('enabledMcpServers', JSON.stringify(['tavily', 42, null, 'github']))
    expect(loadEnabledMcp()).toEqual(['tavily', 'github'])
  })

  it('returns an empty array when stored value is not an array', () => {
    localStorage.setItem('enabledMcpServers', JSON.stringify({ tavily: true }))
    expect(loadEnabledMcp()).toEqual([])
  })
})

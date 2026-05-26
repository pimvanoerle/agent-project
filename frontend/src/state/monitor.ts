export interface SessionInfo {
  model: string
  cwd: string
  activeMcpServers: string[]
  allowedTools: string[]
  sessionId: string | null
}

export interface MonitorEvent {
  id: number
  ts: number
  name: string
  data: unknown
}

export interface Totals {
  turns: number
  inputTokens: number
  outputTokens: number
  costUsd: number
}

export interface MonitorState {
  events: MonitorEvent[]
  nextId: number
  session: SessionInfo | null
  totals: Totals
  activeCount: number
  isActive: boolean
}

export type MonitorAction =
  | { type: 'newQuery' }
  | { type: 'event'; name: string; data: string }
  | { type: 'streamEnd' }

export const MAX_EVENTS = 500

export const initialMonitorState: MonitorState = {
  events: [],
  nextId: 1,
  session: null,
  totals: { turns: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 },
  activeCount: 0,
  isActive: false,
}

export function monitorReducer(state: MonitorState, action: MonitorAction): MonitorState {
  switch (action.type) {
    case 'newQuery':
      return {
        ...state,
        events: [],
        activeCount: 0,
        isActive: true,
        totals: { turns: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 },
        // session is preserved until the next session_info arrives
      }
    case 'streamEnd':
      return { ...state, isActive: false }
    case 'event': {
      let parsed: unknown
      try {
        parsed = JSON.parse(action.data)
      } catch {
        parsed = action.data
      }

      const ev: MonitorEvent = {
        id: state.nextId,
        ts: Date.now(),
        name: action.name,
        data: parsed,
      }

      const events =
        state.events.length >= MAX_EVENTS
          ? [...state.events.slice(state.events.length - MAX_EVENTS + 1), ev]
          : [...state.events, ev]

      let session = state.session
      let totals = state.totals

      if (
        action.name === 'session_info' &&
        parsed &&
        typeof parsed === 'object'
      ) {
        const p = parsed as Partial<SessionInfo>
        session = {
          model: p.model ?? '',
          cwd: p.cwd ?? '',
          activeMcpServers: Array.isArray(p.activeMcpServers) ? p.activeMcpServers : [],
          allowedTools: Array.isArray(p.allowedTools) ? p.allowedTools : [],
          sessionId: session?.sessionId ?? null,
        }
      } else if (action.name === 'system' && parsed && typeof parsed === 'object') {
        const sid = (parsed as { session_id?: string }).session_id
        if (typeof sid === 'string' && sid.length > 0) {
          session = session
            ? { ...session, sessionId: sid }
            : {
                model: '',
                cwd: '',
                activeMcpServers: [],
                allowedTools: [],
                sessionId: sid,
              }
        }
      } else if (action.name === 'result' && parsed && typeof parsed === 'object') {
        const r = parsed as {
          num_turns?: number
          usage?: { input_tokens?: number; output_tokens?: number }
          total_cost_usd?: number
        }
        totals = {
          turns: typeof r.num_turns === 'number' ? r.num_turns : totals.turns,
          inputTokens:
            typeof r.usage?.input_tokens === 'number'
              ? r.usage.input_tokens
              : totals.inputTokens,
          outputTokens:
            typeof r.usage?.output_tokens === 'number'
              ? r.usage.output_tokens
              : totals.outputTokens,
          costUsd:
            typeof r.total_cost_usd === 'number' ? r.total_cost_usd : totals.costUsd,
        }
      }

      return {
        ...state,
        events,
        nextId: state.nextId + 1,
        session,
        totals,
        activeCount: state.activeCount + 1,
      }
    }
  }
}

import {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type Dispatch,
  type ReactNode,
} from 'react'
import {
  initialMonitorState,
  monitorReducer,
  type MonitorAction,
  type MonitorState,
} from './monitor'

interface MonitorContextValue {
  state: MonitorState
  dispatch: Dispatch<MonitorAction>
}

const MonitorContext = createContext<MonitorContextValue | null>(null)

export function MonitorProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(monitorReducer, initialMonitorState)
  const value = useMemo(() => ({ state, dispatch }), [state])
  return <MonitorContext.Provider value={value}>{children}</MonitorContext.Provider>
}

export function useMonitor(): MonitorContextValue {
  const ctx = useContext(MonitorContext)
  if (!ctx) throw new Error('useMonitor must be used within a MonitorProvider')
  return ctx
}

export type Role = 'user' | 'assistant'

export type MessageStatus = 'streaming' | 'done' | 'error'

export interface FileRef {
  name: string
  size: number
  url: string
}

export interface Message {
  id: string
  role: Role
  content: string
  status: MessageStatus
  error?: string
  files?: FileRef[]
}

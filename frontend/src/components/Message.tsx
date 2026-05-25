import ReactMarkdown from 'react-markdown'
import type { Message as MessageType } from '../types'

interface Props {
  message: MessageType
}

export function Message({ message }: Props) {
  const isUser = message.role === 'user'
  const showCursor = message.status === 'streaming' && message.role === 'assistant'

  return (
    <div
      data-testid={`message-${message.role}`}
      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? 'bg-indigo-600 text-white'
            : 'bg-zinc-800 text-zinc-100'
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <div className="prose prose-invert prose-sm max-w-none prose-pre:bg-zinc-950 prose-pre:text-zinc-100 prose-code:before:hidden prose-code:after:hidden">
            <ReactMarkdown>{message.content || ' '}</ReactMarkdown>
            {showCursor && <span className="inline-block animate-pulse">▌</span>}
          </div>
        )}
        {message.status === 'error' && message.error && (
          <p className="mt-2 text-xs text-red-300">Error: {message.error}</p>
        )}
      </div>
    </div>
  )
}

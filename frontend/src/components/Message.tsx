import ReactMarkdown from 'react-markdown'
import type { Message as MessageType } from '../types'

interface Props {
  message: MessageType
}

export function Message({ message }: Props) {
  const isUser = message.role === 'user'
  const showCursor = message.status === 'streaming' && message.role === 'assistant'
  const files = message.files ?? []

  return (
    <div
      data-testid={`message-${message.role}`}
      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-100'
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

        {files.length > 0 && (
          <ul
            data-testid="message-files"
            className="mt-3 flex flex-col gap-1.5 not-prose"
          >
            {files.map((f) => (
              <li key={f.url}>
                <a
                  href={f.url}
                  download={f.name}
                  className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 transition hover:border-indigo-500 hover:bg-zinc-800"
                >
                  <span className="font-mono">{f.name}</span>
                  <span className="text-zinc-500">
                    {(f.size / 1024).toFixed(1)} KB
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}

        {message.status === 'error' && message.error && (
          <p className="mt-2 text-xs text-red-300">Error: {message.error}</p>
        )}
      </div>
    </div>
  )
}

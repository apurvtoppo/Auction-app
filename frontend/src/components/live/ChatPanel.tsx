import { useEffect, useRef, useState, type FormEvent } from 'react'

import type { ChatMessage, Me } from '../../api/realtime'
import type { LiveAuction } from '../../hooks/useLiveAuction'
import { SKINS, type SkinName } from './skins'

/**
 * The auction chat: anyone in the auction can post, spectators too. Admins can delete a
 * message and mute its author. Text is rendered as plain text (React escapes it).
 */
export function ChatPanel({
  socket,
  skin,
  className = '',
  heightClass = 'h-72',
}: {
  socket: Pick<LiveAuction, 'chat' | 'me' | 'mutedUserIds' | 'send' | 'status'>
  skin: SkinName
  className?: string
  heightClass?: string
}) {
  const s = SKINS[skin]
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const listRef = useRef<HTMLOListElement>(null)
  const isAdmin = socket.me?.roles.includes('admin') ?? false
  const muted = socket.me?.muted ?? false

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [socket.chat.length])

  async function act(run: () => Promise<void>) {
    setError(null)
    try {
      await run()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    setSending(true)
    await act(async () => {
      await socket.send({ type: 'chat_send', text: body })
      setText('')
    })
    setSending(false)
  }

  return (
    <section aria-label="Chat" className={`${s.panel} flex flex-col p-4 ${className}`}>
      <h2 className={`font-display text-lg font-extrabold ${s.heading}`}>Chat</h2>
      <ol ref={listRef} className={`mt-2 flex-1 space-y-2 overflow-y-auto pr-1 text-sm ${heightClass}`} aria-live="polite">
        {socket.chat.length === 0 && <li className={s.muted}>No messages yet. Say hello.</li>}
        {socket.chat.map((m) => (
          <ChatLine
            key={m.id}
            message={m}
            me={socket.me}
            skin={skin}
            isAdmin={isAdmin}
            authorMuted={socket.mutedUserIds.includes(m.user_id)}
            onDelete={() => act(() => socket.send({ type: 'chat_delete', message_id: m.id }))}
            onMute={(mute) =>
              act(() => socket.send({ type: mute ? 'chat_mute' : 'chat_unmute', user_id: m.user_id }))
            }
          />
        ))}
      </ol>
      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-red-100 px-3 py-2 text-sm font-medium text-red-900">
          {error}
        </p>
      )}
      {muted ? (
        <p className={`mt-3 text-sm ${s.muted}`}>The admin has muted you in this chat.</p>
      ) : (
        <form onSubmit={onSubmit} className="mt-3 flex gap-2">
          <label className="sr-only" htmlFor={`chat-${skin}`}>
            Message
          </label>
          <input
            id={`chat-${skin}`}
            value={text}
            maxLength={600}
            placeholder="Type a message"
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
            className={`min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm outline-none ${s.input}`}
          />
          <button
            type="submit"
            disabled={!text.trim() || sending || socket.status !== 'open'}
            className={`rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${s.button}`}
          >
            Send
          </button>
        </form>
      )}
    </section>
  )
}

function ChatLine({
  message,
  me,
  skin,
  isAdmin,
  authorMuted,
  onDelete,
  onMute,
}: {
  message: ChatMessage
  me: Me | null
  skin: SkinName
  isAdmin: boolean
  authorMuted: boolean
  onDelete: () => void
  onMute: (mute: boolean) => void
}) {
  const s = SKINS[skin]
  const mine = me?.user_id === message.user_id
  const time = new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return (
    <li className="group">
      <p className="break-words">
        <span className={`font-semibold ${s.heading}`}>{mine ? 'You' : message.author_name}</span>
        <span className={`ml-2 text-xs ${s.muted}`}>{time}</span>
      </p>
      <p className={`break-words ${s.heading} opacity-90`}>{message.text}</p>
      {isAdmin && (
        <div className="mt-0.5 flex gap-1 text-xs">
          <button type="button" className={`rounded px-1.5 py-0.5 ${s.ghostButton}`} onClick={onDelete}>
            Delete
          </button>
          {!mine && (
            <button type="button" className={`rounded px-1.5 py-0.5 ${s.ghostButton}`} onClick={() => onMute(!authorMuted)}>
              {authorMuted ? 'Unmute' : 'Mute'} {message.author_name}
            </button>
          )}
        </div>
      )}
    </li>
  )
}

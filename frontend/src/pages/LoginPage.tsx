import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'

import { ApiError } from '../api/client'
import { useAuth } from '../hooks/useAuth'
import { homePathFor } from '../roles'

export function LoginPage() {
  const { user, signIn } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (user) return <Navigate to={homePathFor(user.roles)} replace />

  const pinValid = /^\d{4,6}$/.test(pin)
  const canSubmit = username.trim().length > 0 && pinValid && !submitting

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      const me = await signIn(username, pin)
      navigate(homePathFor(me.roles), { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')
      setPin('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden bg-slate-950 px-4 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full bg-amber-500/25 blur-3xl"
      />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mb-3 text-5xl" aria-hidden>
            🔨
          </div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-white">
            Mock Auction
          </h1>
          <p className="mt-2 text-slate-400">Log in with the username and PIN from your admin.</p>
        </div>

        <form
          onSubmit={onSubmit}
          className="space-y-5 rounded-2xl bg-white p-6 shadow-2xl shadow-black/40"
          noValidate
        >
          <div>
            <label htmlFor="username" className="mb-1.5 block text-sm font-semibold text-slate-700">
              Username
            </label>
            <input
              id="username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30"
            />
          </div>
          <div>
            <label htmlFor="pin" className="mb-1.5 block text-sm font-semibold text-slate-700">
              PIN
            </label>
            <input
              id="pin"
              name="pin"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              aria-describedby="pin-hint"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center text-2xl tracking-[0.5em] outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30"
            />
            <p id="pin-hint" className="mt-1.5 text-xs text-slate-500">
              4 to 6 digits
            </p>
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full rounded-lg bg-amber-500 py-3 font-display text-lg font-extrabold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          >
            {submitting ? 'Logging in…' : 'Log in'}
          </button>
        </form>
      </div>
    </div>
  )
}

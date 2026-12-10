import { APP_NAME } from '../brand'
import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'

import { authConfig } from '../api/auth'
import { ApiError } from '../api/client'
import type { User } from '../api/types'
import { Backdrop } from '../components/Backdrop'
import { setFlashNotice } from '../components/noticeStore'
import { GoogleButton } from '../components/GoogleButton'
import { useAuth } from '../hooks/useAuth'
import { homePathFor } from '../roles'

type Mode = 'login' | 'signup'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/
const PIN_RE = /^\d{4,6}$/
const input =
  'w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30'
const label = 'mb-1.5 block text-sm font-semibold text-slate-700'

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'
}

/** Log in (username or email, PIN for staff roles) or create a spectator profile. */
export function LoginPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('login')
  const config = useQuery({ queryKey: ['auth-config'], queryFn: authConfig, retry: false, staleTime: Infinity })
  const signupEnabled = config.data?.signup_enabled ?? true
  const googleClientId = config.data?.google_client_id ?? null

  if (user) return <Navigate to={homePathFor(user.roles)} replace />
  const done = (me: User) => navigate(homePathFor(me.roles), { replace: true })

  return (
    <div className="relative isolate grid min-h-screen place-items-center overflow-hidden bg-slate-950 px-4 py-10">
      <Backdrop strength={0.55} />
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-slate-950/70 via-slate-950/30 to-slate-950/80" />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mb-2 text-5xl" aria-hidden>
            ⚽
          </div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-white drop-shadow">{APP_NAME}</h1>
          <p className="mt-2 text-slate-200 drop-shadow">
            {mode === 'login' ? 'Log in with your username or email.' : 'Create your profile to watch and chat.'}
          </p>
        </div>

        <div className="rounded-2xl bg-white p-6 shadow-2xl shadow-black/50">
          {signupEnabled && (
            <div role="tablist" aria-label="Log in or create a profile" className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
              {(['login', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={`rounded-lg py-2 transition ${mode === m ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  {m === 'login' ? 'Log in' : 'Create profile'}
                </button>
              ))}
            </div>
          )}
          {mode === 'login' || !signupEnabled ? (
            <LoginForm googleClientId={googleClientId} onDone={done} />
          ) : (
            <SignupForm googleClientId={googleClientId} onDone={done} />
          )}
        </div>
      </div>
    </div>
  )
}

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
      {children}
    </p>
  )
}

function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-slate-500" aria-hidden>
      <span className="h-px flex-1 bg-slate-200" />
      or
      <span className="h-px flex-1 bg-slate-200" />
    </div>
  )
}

const submitClass =
  'w-full rounded-lg bg-amber-500 py-3 font-display text-lg font-extrabold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500'

function LoginForm({ googleClientId, onDone }: { googleClientId: string | null; onDone: (me: User) => void }) {
  const { signIn, signInWithGoogle } = useAuth()
  const [identifier, setIdentifier] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const pinOk = pin === '' || PIN_RE.test(pin)
  const canSubmit = identifier.trim().length > 0 && pinOk && !submitting

  async function run(action: () => Promise<User>) {
    setSubmitting(true)
    setError(null)
    try {
      onDone(await action())
    } catch (err) {
      setError(messageOf(err))
      setPin('')
    } finally {
      setSubmitting(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (canSubmit) void run(() => signIn(identifier.trim(), pin))
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate aria-label="Log in">
      <div>
        <label htmlFor="identifier" className={label}>
          Username or email
        </label>
        <input
          id="identifier"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          className={input}
        />
      </div>
      <div>
        <label htmlFor="pin" className={label}>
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
          className={`${input} text-center text-2xl tracking-[0.5em]`}
        />
        <p id="pin-hint" className="mt-1.5 text-xs text-slate-500">
          {pinOk ? 'Admins, auctioneers and bidders: 4 to 6 digits. Spectators leave this empty.' : 'A PIN has 4 to 6 digits.'}
        </p>
      </div>

      {error && <ErrorText>{error}</ErrorText>}

      <button type="submit" disabled={!canSubmit} className={submitClass}>
        {submitting ? 'Logging in…' : 'Log in'}
      </button>

      {googleClientId && (
        <>
          <OrDivider />
          <GoogleButton
            clientId={googleClientId}
            text="signin_with"
            onCredential={(credential) => void run(() => signInWithGoogle(credential, pin))}
          />
          <p className="text-center text-xs text-slate-500">Admins, auctioneers and bidders: type your PIN above first.</p>
        </>
      )}
    </form>
  )
}

const PROFILE_CREATED = 'Profile created successfully, contact admin for higher roles'

/** Leave the "profile created" message for the screen the new user lands on. */
function created(me: User): User {
  setFlashNotice(PROFILE_CREATED)
  return me
}

/** Google on the Create profile tab may sign in an existing account; staff don't need the hint. */
function createdIfSpectator(me: User): User {
  return me.roles.length === 1 && me.roles[0] === 'spectator' ? created(me) : me
}

function SignupForm({ googleClientId, onDone }: { googleClientId: string | null; onDone: (me: User) => void }) {
  const { signUp, signInWithGoogle } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const nameOk = name.trim().length > 0
  const emailOk = EMAIL_RE.test(email.trim())
  const canSubmit = nameOk && emailOk && !submitting

  async function run(action: () => Promise<User>) {
    setSubmitting(true)
    setError(null)
    try {
      onDone(await action())
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setSubmitting(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (canSubmit) void run(() => signUp(name.trim(), email.trim()).then(created))
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate aria-label="Create profile">
      <div>
        <label htmlFor="signup-name" className={label}>
          Your name
        </label>
        <input
          id="signup-name"
          autoComplete="name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={input}
        />
      </div>
      <div>
        <label htmlFor="signup-email" className={label}>
          Email
        </label>
        <input
          id="signup-email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={email.trim() !== '' && !emailOk}
          className={input}
        />
        {email.trim() !== '' && !emailOk && <p className="mt-1.5 text-xs text-red-700">Enter a valid email address.</p>}
      </div>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">Join the application to view the auction</p>

      {error && <ErrorText>{error}</ErrorText>}

      <button type="submit" disabled={!canSubmit} className={submitClass}>
        {submitting ? 'Creating…' : 'Create profile'}
      </button>

      {googleClientId && (
        <>
          <OrDivider />
          <GoogleButton
            clientId={googleClientId}
            text="signup_with"
            onCredential={(credential) => void run(() => signInWithGoogle(credential, undefined, name.trim()).then(createdIfSpectator))}
          />
          <p className="text-center text-xs text-slate-500">With Google, we use the name above, or your Google name.</p>
        </>
      )}
    </form>
  )
}

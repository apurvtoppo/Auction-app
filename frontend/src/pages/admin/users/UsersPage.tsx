import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'

import { errorText } from '../../../api/errors'
import { needsPin, ROLES, type Role, type User } from '../../../api/types'
import { createUser, deleteUser, listUsers, roleProblem, setRoles, updateUser, type UserEdit } from '../../../api/users'
import { useAuth } from '../../../hooks/useAuth'
import { ROLE_INFO } from '../../../roles'
import { ErrorNote } from '../ErrorNote'
import { card, inputClass, labelClass, primaryButton, secondaryButton } from '../ui'

const PIN_RE = /^\d{4,6}$/
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,50}$/
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/

/**
 * Admin: add, edit and delete users, give them roles, and reset PINs. Teams get owners on the
 * auction page.
 * People can also create their own spectator profile from the login page; they show up here.
 */
export function UsersPage() {
  const users = useQuery({ queryKey: ['users'], queryFn: listUsers })
  return (
    <div className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-extrabold">Users and roles</h2>
        <p className="mt-1 text-slate-600">
          A user can hold several roles, but never Auctioneer and Bidder together. Admins, auctioneers and bidders
          log in with a PIN; spectators don't need one. People who create their own profile join as spectators.
          Link a bidder to a team on the auction's setup page.
        </p>
      </header>
      <NewUserForm />
      <section className={card} aria-label="All users">
        {users.isPending && <p className="text-slate-600">Loading users…</p>}
        {users.isError && <ErrorNote>{errorText(users.error)}</ErrorNote>}
        {users.data && (
          <ul className="divide-y divide-slate-100">
            {users.data.map((u) => (
              <UserRow key={u.id} user={u} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function RolePicker({ value, onChange, idPrefix }: { value: Role[]; onChange: (roles: Role[]) => void; idPrefix: string }) {
  const toggle = (role: Role) => onChange(value.includes(role) ? value.filter((r) => r !== role) : ROLES.filter((r) => r === role || value.includes(r)))
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Roles">
      {ROLES.map((role) => {
        const on = value.includes(role)
        const blocked = !on && ((role === 'bidder' && value.includes('auctioneer')) || (role === 'auctioneer' && value.includes('bidder')))
        return (
          <label
            key={role}
            htmlFor={`${idPrefix}-${role}`}
            title={blocked ? 'A user cannot be both Auctioneer and Bidder.' : undefined}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium ${
              on ? 'border-indigo-600 bg-indigo-50 text-indigo-800' : 'border-slate-300 text-slate-700'
            } ${blocked ? 'cursor-not-allowed opacity-50' : ''}`}
          >
            <input id={`${idPrefix}-${role}`} type="checkbox" className="sr-only" checked={on} disabled={blocked} onChange={() => toggle(role)} />
            <span aria-hidden="true">{ROLE_INFO[role].emoji}</span>
            {ROLE_INFO[role].label}
          </label>
        )
      })}
    </div>
  )
}

function NewUserForm() {
  const queryClient = useQueryClient()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [pin, setPin] = useState('')
  const [roles, setRolesState] = useState<Role[]>(['bidder'])
  const pinNeeded = needsPin(roles)
  const [localError, setLocalError] = useState<string | null>(null)
  const [created, setCreated] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: () =>
      createUser({
        username: username.trim() || undefined,
        email: email.trim() || undefined,
        display_name: displayName.trim(),
        pin: pinNeeded ? pin : undefined,
        roles,
      }),
    onSuccess: (u) => {
      setCreated(`${u.display_name} can now log in as ${u.email ?? u.username}${u.email ? ` or ${u.username}` : ''}.`)
      setUsername('')
      setEmail('')
      setDisplayName('')
      setPin('')
      void queryClient.invalidateQueries({ queryKey: ['users'] })
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setCreated(null)
    const problem = !displayName.trim()
      ? 'Add a display name.'
      : !username.trim() && !email.trim()
        ? 'Add a username or an email.'
        : username.trim() && !USERNAME_RE.test(username.trim())
          ? 'Username must be 3 to 50 letters, numbers, dots, dashes or underscores.'
          : email.trim() && !EMAIL_RE.test(email.trim())
            ? 'Enter a valid email address.'
            : pinNeeded && !PIN_RE.test(pin)
              ? 'Admins, auctioneers and bidders need a PIN of 4 to 6 digits.'
              : roleProblem(roles)
    setLocalError(problem)
    if (!problem) create.mutate()
  }

  return (
    <form onSubmit={onSubmit} className={`${card} space-y-4`} aria-label="New user">
      <h3 className="font-display text-lg font-bold">Add a user</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Display name</span>
          <input className={`${inputClass} mt-1`} value={displayName} maxLength={100} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>Email (optional if there's a username)</span>
          <input className={`${inputClass} mt-1`} type="email" value={email} autoComplete="off" maxLength={254} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>Username (optional if there's an email)</span>
          <input className={`${inputClass} mt-1`} value={username} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>{pinNeeded ? 'PIN (4 to 6 digits)' : 'PIN (not needed for spectators)'}</span>
          <input
            className={`${inputClass} mt-1`}
            value={pinNeeded ? pin : ''}
            disabled={!pinNeeded}
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
        </label>
      </div>
      <RolePicker value={roles} onChange={setRolesState} idPrefix="new" />
      {localError && <ErrorNote>{localError}</ErrorNote>}
      {create.isError && <ErrorNote>{errorText(create.error)}</ErrorNote>}
      {created && (
        <p role="status" className="text-sm font-medium text-emerald-700">
          {created}
        </p>
      )}
      <button type="submit" className={primaryButton} disabled={create.isPending}>
        {create.isPending ? 'Adding…' : 'Add user'}
      </button>
    </form>
  )
}

function UserRow({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const me = useAuth().user
  const [editing, setEditing] = useState(false)
  const [roles, setRolesState] = useState<Role[]>(user.roles)
  const [resetting, setResetting] = useState(false)
  const [pin, setPin] = useState('')
  const [rolePin, setRolePin] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const changed = roles.join() !== user.roles.join()
  // A spectator who signed up has no PIN; giving them a staff role needs one.
  const askPin = changed && needsPin(roles) && user.has_pin === false
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['users'] })

  const saveRoles = useMutation({
    mutationFn: () => setRoles(user.id, roles, askPin ? rolePin : undefined),
    onSuccess: (u) => {
      setRolesState(u.roles)
      setRolePin('')
      setNote('Roles saved.')
      void refresh()
    },
  })
  const savePin = useMutation({
    mutationFn: () => updateUser(user.id, { pin }),
    onSuccess: () => {
      setResetting(false)
      setPin('')
      setNote('PIN saved.')
      void refresh()
    },
  })
  const problem = roleProblem(roles) ?? (askPin && !PIN_RE.test(rolePin) ? 'Set a PIN (4 to 6 digits) for this role.' : null)

  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p>
          <span className="font-semibold text-slate-900">{user.display_name}</span>{' '}
          <span className="text-sm text-slate-500">@{user.username}</span>
          {user.email && <span className="ml-2 text-sm text-slate-600">{user.email}</span>}
          {user.google_linked && <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">Google</span>}
          {user.has_pin === false && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">No PIN</span>}
        </p>
        {note && (
          <span role="status" className="text-sm font-medium text-emerald-700">
            {note}
          </span>
        )}
      </div>
      <RolePicker value={roles} onChange={(r) => (setNote(null), setRolesState(r))} idPrefix={`u${user.id}`} />
      <div className="flex flex-wrap items-center gap-2">
        {changed && (
          <>
            {askPin && (
              <div className="w-32">
                <input
                  aria-label={`PIN for ${user.display_name}`}
                  placeholder="PIN for role"
                  className={inputClass}
                  inputMode="numeric"
                  maxLength={6}
                  value={rolePin}
                  onChange={(e) => setRolePin(e.target.value.replace(/\D/g, ''))}
                />
              </div>
            )}
            <button type="button" className={`${primaryButton} px-3 py-1.5 text-sm`} disabled={!!problem || saveRoles.isPending} onClick={() => saveRoles.mutate()}>
              Save roles
            </button>
            <button type="button" className={`${secondaryButton} px-3 py-1.5 text-sm`} onClick={() => setRolesState(user.roles)}>
              Undo
            </button>
          </>
        )}
        {resetting ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (PIN_RE.test(pin)) savePin.mutate()
            }}
          >
            <input aria-label={`New PIN for ${user.display_name}`} className={`${inputClass} w-28`} inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            <button type="submit" className={`${primaryButton} px-3 py-1.5 text-sm`} disabled={!PIN_RE.test(pin) || savePin.isPending}>
              Set PIN
            </button>
            <button type="button" className="text-sm text-slate-600 hover:underline" onClick={() => setResetting(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className="text-sm font-medium text-indigo-700 hover:underline" onClick={() => (setNote(null), setResetting(true))}>
            {user.has_pin === false ? 'Set PIN' : 'Reset PIN'}
          </button>
        )}
        {!editing && (
          <button
            type="button"
            className="text-sm font-medium text-indigo-700 hover:underline"
            aria-label={`Edit details of ${user.display_name}`}
            onClick={() => (setNote(null), setEditing(true))}
          >
            Edit details
          </button>
        )}
        {me?.id !== user.id && <DeleteUserButton user={user} />}
      </div>
      {editing && (
        <EditDetailsForm
          user={user}
          onDone={(saved) => {
            setEditing(false)
            if (saved) setNote('Details saved.')
            void refresh()
          }}
        />
      )}
      {changed && problem && <ErrorNote>{problem}</ErrorNote>}
      {saveRoles.isError && <ErrorNote>{errorText(saveRoles.error)}</ErrorNote>}
      {savePin.isError && <ErrorNote>{errorText(savePin.error)}</ErrorNote>}
    </li>
  )
}

function EditDetailsForm({ user, onDone }: { user: User; onDone: (saved: boolean) => void }) {
  const [displayName, setDisplayName] = useState(user.display_name)
  const [username, setUsername] = useState(user.username)
  const [email, setEmail] = useState(user.email ?? '')
  const [problem, setProblem] = useState<string | null>(null)

  const changes: UserEdit = {}
  if (displayName.trim() !== user.display_name) changes.display_name = displayName.trim()
  if (username.trim() !== user.username) changes.username = username.trim()
  if (email.trim() !== (user.email ?? '')) changes.email = email.trim()
  const save = useMutation({ mutationFn: () => updateUser(user.id, changes), onSuccess: () => onDone(true) })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const p = !displayName.trim()
      ? 'Add a display name.'
      : !USERNAME_RE.test(username.trim())
        ? 'Username must be 3 to 50 letters, numbers, dots, dashes or underscores.'
        : email.trim() && !EMAIL_RE.test(email.trim())
          ? 'Enter a valid email address.'
          : null
    setProblem(p)
    if (!p && Object.keys(changes).length > 0) save.mutate()
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3" aria-label={`Edit ${user.display_name}`}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={labelClass}>Display name</span>
          <input className={`${inputClass} mt-1`} value={displayName} maxLength={100} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>Username</span>
          <input className={`${inputClass} mt-1`} value={username} maxLength={50} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>Email (leave empty to remove)</span>
          <input className={`${inputClass} mt-1`} type="email" value={email} maxLength={254} autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
        </label>
      </div>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {save.isError && <ErrorNote>{errorText(save.error)}</ErrorNote>}
      <div className="flex gap-2">
        <button type="submit" className={`${primaryButton} px-3 py-1.5 text-sm`} disabled={save.isPending || Object.keys(changes).length === 0}>
          {save.isPending ? 'Saving…' : 'Save details'}
        </button>
        <button type="button" className={`${secondaryButton} px-3 py-1.5 text-sm`} onClick={() => onDone(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function DeleteUserButton({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const remove = useMutation({
    mutationFn: () => deleteUser(user.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['users'] }),
  })

  if (remove.isError) {
    return (
      <span role="alert" className="text-sm font-medium text-red-700">
        {errorText(remove.error)}{' '}
        <button type="button" className="text-slate-600 underline" onClick={() => (remove.reset(), setConfirming(false))}>
          OK
        </button>
      </span>
    )
  }
  if (!confirming) {
    return (
      <button type="button" className="text-sm font-medium text-red-700 hover:underline" aria-label={`Delete ${user.display_name}`} onClick={() => setConfirming(true)}>
        Delete
      </button>
    )
  }
  return (
    <span className="flex items-center gap-2 text-sm">
      <span className="text-slate-700">Delete {user.display_name} for good?</span>
      <button type="button" className="rounded-md bg-red-700 px-2 py-1 font-semibold text-white hover:bg-red-600" disabled={remove.isPending} onClick={() => remove.mutate()}>
        Yes, delete
      </button>
      <button type="button" className="text-slate-600 hover:underline" onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </span>
  )
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'

import { errorText } from '../../../api/errors'
import { ROLES, type Role, type User } from '../../../api/types'
import { createUser, listUsers, roleProblem, setRoles, updateUser } from '../../../api/users'
import { ROLE_INFO } from '../../../roles'
import { ErrorNote } from '../ErrorNote'
import { card, inputClass, labelClass, primaryButton, secondaryButton } from '../ui'

const PIN_RE = /^\d{4,6}$/
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,50}$/

/** Admin: create users, give them roles, and reset PINs. Teams get owners on the auction page. */
export function UsersPage() {
  const users = useQuery({ queryKey: ['users'], queryFn: listUsers })
  return (
    <div className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-extrabold">Users and roles</h2>
        <p className="mt-1 text-slate-600">
          A user can hold several roles, but never Auctioneer and Bidder together. Link a bidder to a team on the
          auction's setup page.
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
  const [displayName, setDisplayName] = useState('')
  const [pin, setPin] = useState('')
  const [roles, setRolesState] = useState<Role[]>(['bidder'])
  const [localError, setLocalError] = useState<string | null>(null)
  const [created, setCreated] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: () => createUser({ username: username.trim(), display_name: displayName.trim(), pin, roles }),
    onSuccess: (u) => {
      setCreated(`${u.display_name} can now log in as ${u.username}.`)
      setUsername('')
      setDisplayName('')
      setPin('')
      void queryClient.invalidateQueries({ queryKey: ['users'] })
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setCreated(null)
    const problem = !USERNAME_RE.test(username.trim())
      ? 'Username must be 3 to 50 letters, numbers, dots, dashes or underscores.'
      : !displayName.trim()
        ? 'Add a display name.'
        : !PIN_RE.test(pin)
          ? 'PIN must be 4 to 6 digits.'
          : roleProblem(roles)
    setLocalError(problem)
    if (!problem) create.mutate()
  }

  return (
    <form onSubmit={onSubmit} className={`${card} space-y-4`} aria-label="New user">
      <h3 className="font-display text-lg font-bold">Add a user</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={labelClass}>Username</span>
          <input className={`${inputClass} mt-1`} value={username} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>Display name</span>
          <input className={`${inputClass} mt-1`} value={displayName} maxLength={100} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>PIN (4 to 6 digits)</span>
          <input className={`${inputClass} mt-1`} value={pin} inputMode="numeric" autoComplete="off" maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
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
  const [roles, setRolesState] = useState<Role[]>(user.roles)
  const [resetting, setResetting] = useState(false)
  const [pin, setPin] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const changed = roles.join() !== user.roles.join()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['users'] })

  const saveRoles = useMutation({
    mutationFn: () => setRoles(user.id, roles),
    onSuccess: (u) => {
      setRolesState(u.roles)
      setNote('Roles saved.')
      void refresh()
    },
  })
  const savePin = useMutation({
    mutationFn: () => updateUser(user.id, { pin }),
    onSuccess: () => {
      setResetting(false)
      setPin('')
      setNote('PIN reset.')
    },
  })
  const problem = roleProblem(roles)

  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p>
          <span className="font-semibold text-slate-900">{user.display_name}</span>{' '}
          <span className="text-sm text-slate-500">@{user.username}</span>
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
            Reset PIN
          </button>
        )}
      </div>
      {changed && problem && <ErrorNote>{problem}</ErrorNote>}
      {saveRoles.isError && <ErrorNote>{errorText(saveRoles.error)}</ErrorNote>}
      {savePin.isError && <ErrorNote>{errorText(savePin.error)}</ErrorNote>}
    </li>
  )
}

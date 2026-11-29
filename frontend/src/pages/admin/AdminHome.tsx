import { NavLink, Outlet } from 'react-router-dom'

import { RoleShell } from '../../components/RoleShell'

interface Section {
  label: string
  to?: string
}

const SECTIONS: Section[] = [
  { label: 'Overview', to: '/admin' },
  { label: 'Auctions and teams', to: '/admin/auctions' },
  { label: 'Import players', to: '/admin/import' },
  { label: 'Players', to: '/admin/players' },
  { label: 'Users and roles', to: '/admin/users' },
  { label: 'Background picture', to: '/admin/background' },
  { label: 'Live monitor', to: '/admin/live' },
  { label: 'Live debug', to: '/live-debug' },
  { label: 'Results', to: '/admin/results' },
]

/** Admin control panel: section nav on the left, the open section on the right. */
export function AdminHome() {
  return (
    <RoleShell title="Admin control panel" className="bg-slate-100 text-slate-900" barClassName="bg-white border-b border-slate-200">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Admin sections" className="rounded-xl bg-white p-3 shadow-sm">
          <ul className="flex gap-1 overflow-x-auto text-sm md:block md:space-y-1">
            {SECTIONS.map((s) => (
              <li key={s.label} className="shrink-0">
                {s.to ? (
                  <NavLink
                    to={s.to}
                    end={s.to === '/admin'}
                    className={({ isActive }) =>
                      `block rounded-md px-3 py-2 font-medium ${
                        isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-100'
                      }`
                    }
                  >
                    {s.label}
                  </NavLink>
                ) : (
                  <span className="block rounded-md px-3 py-2 text-slate-400" title="Coming soon">
                    {s.label}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </RoleShell>
  )
}

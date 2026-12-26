import { Bell, Crown, House, LayoutDashboard, User, Wallet } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { supabaseConfigurado } from '../lib/supabase'
import { Logo } from './ui'

const abas = [
  { to: '/', rotulo: 'Ofertas', Icone: House },
  { to: '/carteira', rotulo: 'Carteira', Icone: Wallet },
  { to: '/alertas', rotulo: 'Alertas', Icone: Bell },
  { to: '/conta', rotulo: 'Conta', Icone: User },
]

export function Layout() {
  const { session, profile, meuPlano } = useAuth()
  const admin = profile?.papel === 'admin'
  return (
    <div className="min-h-dvh lg:flex">
      {/* PC: barra lateral */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-borda bg-white px-5 py-6 lg:flex">
        <Link to="/" aria-label="Best Promo">
          <Logo />
        </Link>
        <nav className="mt-10 flex flex-col gap-1">
          {abas.map(({ to, rotulo, Icone }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                  isActive ? 'bg-roxo-50 text-roxo-600' : 'text-tinta-2 hover:bg-lavanda'
                }`
              }
            >
              <Icone className="size-5" />
              {rotulo}
            </NavLink>
          ))}
          {admin && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold ${isActive ? 'bg-roxo-50 text-roxo-600' : 'text-tinta-2 hover:bg-lavanda'}`
              }
            >
              <LayoutDashboard className="size-5" />
              Admin
            </NavLink>
          )}
        </nav>
        <Link
          to="/planos"
          className="mt-auto rounded-2xl bg-gradient-to-br from-roxo-500 to-roxo-700 p-4 text-white shadow-roxo"
        >
          <Crown className="mb-2 size-6 text-amber-300" />
          <p className="font-bold">{session && meuPlano ? `Plano ${meuPlano.nome}` : "Conheça os planos"}</p>
          <p className="text-xs text-roxo-100">Ganhe até 70% da comissão de volta</p>
        </Link>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Celular: cabeçalho */}
        <header className="sticky top-0 z-10 bg-lavanda/90 backdrop-blur lg:hidden">
          <div className="mx-auto flex h-16 max-w-xl items-center justify-between px-4">
            <Link to="/" aria-label="Best Promo">
              <Logo />
            </Link>
            <div className="flex items-center gap-1">
              {admin && (
                <Link to="/admin" className="grid size-10 place-items-center rounded-full text-tinta-2 hover:bg-white" aria-label="Admin">
                  <LayoutDashboard className="size-5" />
                </Link>
              )}
              <Link to="/alertas" className="grid size-10 place-items-center rounded-full text-tinta hover:bg-white" aria-label="Alertas">
                <Bell className="size-5" />
              </Link>
            </div>
          </div>
        </header>

        {!supabaseConfigurado && (
          <p className="bg-amber-100 px-4 py-2 text-center text-xs text-amber-800">Supabase não configurado: preencha .env.local</p>
        )}

        <main className="flex-1 pb-24 lg:pb-8">
          <Outlet />
        </main>

        {/* Celular: barra inferior */}
        <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-borda bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          <ul className="mx-auto grid max-w-xl grid-cols-4">
            {abas.map(({ to, rotulo, Icone }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    `flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                      isActive ? 'text-verde-600' : 'text-tinta-3'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icone className="size-[22px]" strokeWidth={isActive ? 2.4 : 1.8} />
                      {rotulo}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  )
}

import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { RequireAdmin } from './auth/RequireAdmin'
import { Layout } from './components/Layout'
import './index.css'
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })))
import { Alertas } from './pages/Alertas'
import { Carteira } from './pages/Carteira'
import { Comprovante } from './pages/Comprovante'
import { Conta } from './pages/Conta'
import { Privacidade, Termos } from './pages/Legal'
import { Oferta } from './pages/Oferta'
import { Ofertas } from './pages/Ofertas'
import { NaoEncontrada } from './pages/Placeholders'
import { Planos } from './pages/Planos'
import { Saque } from './pages/Saque'

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Ofertas /> },
      { path: '/oferta/:id', element: <Oferta /> },
      { path: '/carteira', element: <Carteira /> },
      { path: '/saque', element: <Saque /> },
      { path: '/comprovante', element: <Comprovante /> },
      { path: '/alertas', element: <Alertas /> },
      { path: '/conta', element: <Conta /> },
      { path: '/planos', element: <Planos /> },
      { path: '/termos', element: <Termos /> },
      { path: '/privacidade', element: <Privacidade /> },
      { path: '/admin', element: <RequireAdmin><Suspense fallback={null}><Admin /></Suspense></RequireAdmin> },
      { path: '*', element: <NaoEncontrada /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
)

import { ChevronLeft, Tag } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'

export function Logo({ tamanho = 'md' }: { tamanho?: 'md' | 'lg' }) {
  const lg = tamanho === 'lg'
  return (
    <span className={`inline-flex items-start font-extrabold leading-[0.85] tracking-tight ${lg ? 'text-5xl' : 'text-2xl'}`}>
      <span className="flex flex-col">
        <span className="text-tinta">Best</span>
        <span className="text-verde-600">Promo</span>
      </span>
      <span className={`ml-1 grid rotate-12 place-items-center rounded-lg bg-verde-500 text-white ${lg ? 'size-10' : 'size-5 rounded-md'}`}>
        <Tag className={lg ? 'size-6' : 'size-3'} strokeWidth={2.5} />
      </span>
    </span>
  )
}

export function Pagina({
  titulo,
  voltar,
  acao,
  children,
  larga,
}: {
  titulo?: string
  voltar?: boolean
  acao?: ReactNode
  children?: ReactNode
  larga?: boolean
}) {
  const navigate = useNavigate()
  return (
    <section className={`mx-auto w-full px-4 py-4 lg:px-8 lg:py-8 ${larga ? 'max-w-6xl' : 'max-w-xl lg:max-w-4xl'}`}>
      {titulo && (
        <div className="mb-5 flex items-center gap-2">
          {voltar && (
            <button onClick={() => navigate(-1)} className="-ml-2 grid size-9 place-items-center rounded-full text-tinta hover:bg-white lg:hidden" aria-label="Voltar">
              <ChevronLeft className="size-5" />
            </button>
          )}
          <h1 className="flex-1 text-xl font-bold lg:text-2xl">{titulo}</h1>
          {acao}
        </div>
      )}
      {children}
    </section>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-borda bg-white p-4 shadow-card ${className}`}>{children}</div>
}

export function Vazio({ texto, icone }: { texto: string; icone?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-roxo-200 bg-white/60 p-8 text-center text-sm text-tinta-3">
      {icone && <span className="grid size-12 place-items-center rounded-full bg-roxo-50 text-roxo-500">{icone}</span>}
      {texto}
    </div>
  )
}

export function IconeCirculo({ children, cor = 'roxo' }: { children: ReactNode; cor?: 'roxo' | 'verde' | 'laranja' | 'vermelho' }) {
  const cores = {
    roxo: 'bg-roxo-50 text-roxo-500',
    verde: 'bg-verde-50 text-verde-600',
    laranja: 'bg-orange-50 text-orange-500',
    vermelho: 'bg-red-50 text-red-500',
  }
  return <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${cores[cor]}`}>{children}</span>
}

export function Selo({ children, cor = 'verde' }: { children: ReactNode; cor?: 'verde' | 'roxo' | 'cinza' | 'vermelho' }) {
  const cores = {
    verde: 'bg-verde-100 text-verde-700',
    roxo: 'bg-roxo-100 text-roxo-700',
    cinza: 'bg-zinc-100 text-tinta-2',
    vermelho: 'bg-red-100 text-red-700',
  }
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${cores[cor]}`}>{children}</span>
}

export function Botao({
  children,
  variante = 'primario',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variante?: 'primario' | 'verde' | 'secundario' | 'perigo' | 'fantasma' }) {
  const base =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50'
  const cor = {
    primario: 'bg-roxo-500 text-white shadow-roxo hover:bg-roxo-600',
    verde: 'bg-verde-500 text-white hover:bg-verde-600',
    secundario: 'border border-borda bg-white text-tinta hover:bg-roxo-50',
    perigo: 'bg-red-600 text-white hover:bg-red-700',
    fantasma: 'text-roxo-600 hover:bg-roxo-50',
  }[variante]
  return (
    <button className={`${base} ${cor} ${className}`} {...props}>
      {children}
    </button>
  )
}

export const campo =
  'w-full min-h-11 rounded-xl border border-borda bg-white px-3 text-sm text-tinta outline-none placeholder:text-tinta-3 focus:border-roxo-400 focus:ring-4 focus:ring-roxo-100'

export function Rotulo({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-tinta">
      {children}
    </label>
  )
}

export function Aviso({ children, tom = 'info' }: { children: ReactNode; tom?: 'info' | 'alerta' }) {
  const c = tom === 'alerta' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-roxo-50 text-roxo-700 border-roxo-100'
  return <p className={`rounded-xl border px-3 py-2 text-sm ${c}`}>{children}</p>
}

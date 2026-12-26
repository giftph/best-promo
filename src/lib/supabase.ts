import { createClient } from '@supabase/supabase-js'

// Só a chave PÚBLICA (anon). service_role nunca entra no front.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseConfigurado = Boolean(url && anonKey)

if (!supabaseConfigurado) {
  console.warn('Supabase não configurado: preencha .env.local (veja .env.example).')
}

export const supabase = createClient(url ?? 'http://127.0.0.1:54321', anonKey ?? 'nao-configurado', {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

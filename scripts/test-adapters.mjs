// Testa a checagem de domínio permitido e o bloqueio dos adaptadores não configurados.
import assert from 'node:assert/strict'
import { adaptadores, AdaptadorNaoConfigurado, destinoPermitido } from '../supabase/functions/_shared/adapters.ts'

const dom = ['loja.example.com']
const casos = [
  ['https://loja.example.com/p/1', true],
  ['https://www.loja.example.com/p/1', false], // subdomínio não vale (domínio exato)
  ['https://LOJA.example.com./p/1', true], // maiúsculas e ponto final normalizados
  ['http://loja.example.com/p/1', false], // sem https
  ['https://loja.example.com.evil.com/', false], // sufixo enganoso
  ['https://evilloja.example.com/', false], // não é subdomínio
  ['https://loja.example.com@evil.com/', false], // userinfo
  ['https://user:pw@loja.example.com/', false],
  ['https://loja.example.com:8443/', false], // porta
  ['javascript:alert(1)', false],
  ['//loja.example.com/', false],
  ['nao é url', false],
]
let ok = 0
for (const [url, esperado] of casos) {
  assert.equal(destinoPermitido(url, dom), esperado, url)
  ok++
}
assert.equal(destinoPermitido('https://loja.example.com/', []), false, 'lista vazia bloqueia tudo')
ok++

for (const slug of ['shopee', 'awin', 'mercado-livre']) {
  assert.throws(() => adaptadores[slug]('https://x', 'abc'), AdaptadorNaoConfigurado, slug)
  ok++
}
assert.equal(Object.keys(adaptadores).some((s) => s.includes('amazon')), false, 'sem Amazon')
ok++

console.log(`adaptadores: ${ok} testes passaram`)

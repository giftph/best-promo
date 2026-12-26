// Tentativas de burlar o "Gerar link": validação, redirecionamentos, DNS interno e limpeza de parâmetros.
import assert from 'node:assert/strict'
import { Bloqueado, ipInterno, limparParametros, seguirRedirecionamentos, validarUrl } from '../supabase/functions/_shared/link.ts'
import { geradores } from '../supabase/functions/_shared/redes.ts'

let ok = 0
const passa = (nome, fn) => { fn(); ok++; }
const bloqueia = (raw, dominios, motivo) => {
  assert.throws(() => validarUrl(raw, dominios), (e) => e instanceof Bloqueado && e.motivo === motivo, `${raw} → ${motivo}`)
  ok++
}

const D = ['loja.example.com', 'curto.example.com']

// ── Validação de URL ─────────────────────────────────────────
passa('aceita https exato', () => assert.equal(validarUrl('https://loja.example.com/p/1?x=1', D).hostname, 'loja.example.com'))
bloqueia('http://loja.example.com/p/1', D, 'nao_https')
bloqueia('javascript:alert(1)', D, 'nao_https')
bloqueia('ftp://loja.example.com/', D, 'nao_https')
bloqueia('https://loja.example.com.evil.com/', D, 'dominio_nao_permitido')
bloqueia('https://xloja.example.com/', D, 'dominio_nao_permitido')
bloqueia('https://www.loja.example.com/', D, 'dominio_nao_permitido') // subdomínio não vale
bloqueia('https://loja.example.com@evil.com/', D, 'credenciais_na_url')
bloqueia('https://user:senha@loja.example.com/', D, 'credenciais_na_url')
bloqueia('https://loja.example.com:8443/', D, 'porta')
bloqueia('https://127.0.0.1/', ['127.0.0.1'], 'ip_literal')
bloqueia('https://2130706433/', ['127.0.0.1'], 'ip_literal') // 127.0.0.1 em decimal
bloqueia('https://0x7f.1/', ['127.0.0.1'], 'ip_literal')
bloqueia('https://[::1]/', ['[::1]'], 'ip_literal')
bloqueia('https://loja.example.com/' + 'a'.repeat(2100), D, 'url_invalida')
bloqueia('não é url', D, 'url_invalida')
bloqueia(null, D, 'url_invalida')

// ── IPs internos ─────────────────────────────────────────────
for (const ip of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.5.4', '172.31.255.255', '192.168.0.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '224.0.0.1']) {
  assert.equal(ipInterno(ip), true, ip); ok++
}
for (const ip of ['8.8.8.8', '172.32.0.1', '2001:4860:4860::8888']) {
  assert.equal(ipInterno(ip), false, ip); ok++
}

// ── Redirecionamentos (rede simulada) ────────────────────────
const resp = (status, location) => new Response(null, { status, headers: location ? { location } : {} })
const dnsPublico = async () => ['93.184.216.34']
const deps = (mapa, resolver = dnsPublico) => ({
  fetch: async (url) => (mapa[url] ? mapa[url]() : resp(200)),
  resolver,
})
const segue = (url, mapa, resolver) => seguirRedirecionamentos(new URL(url), D, deps(mapa, resolver))
const rejeita = async (p, motivo) => {
  await assert.rejects(p, (e) => e instanceof Bloqueado && e.motivo === motivo, motivo)
  ok++
}

const r1 = await segue('https://curto.example.com/abc', { 'https://curto.example.com/abc': () => resp(302, 'https://loja.example.com/produto-i.1.2?aff=x') })
assert.equal(r1.url.href, 'https://loja.example.com/produto-i.1.2?aff=x'); assert.equal(r1.saltos, 1); ok++

await rejeita(segue('https://curto.example.com/abc', { 'https://curto.example.com/abc': () => resp(302, 'https://evil.com/') }), 'dominio_nao_permitido')
await rejeita(segue('https://curto.example.com/abc', { 'https://curto.example.com/abc': () => resp(301, 'http://loja.example.com/') }), 'nao_https')
await rejeita(segue('https://curto.example.com/abc', { 'https://curto.example.com/abc': () => resp(302, 'https://169.254.169.254/latest/meta-data') }), 'ip_literal')
await rejeita(segue('https://curto.example.com/abc', { 'https://curto.example.com/abc': () => resp(302) }), 'redirect_sem_destino')
await rejeita(segue('https://curto.example.com/a', {
  'https://curto.example.com/a': () => resp(302, 'https://curto.example.com/b'),
  'https://curto.example.com/b': () => resp(302, 'https://curto.example.com/a'),
}), 'loop')
const cadeia = {}
for (let i = 0; i < 10; i++) cadeia[`https://curto.example.com/${i}`] = () => resp(302, `https://curto.example.com/${i + 1}`)
await rejeita(segue('https://curto.example.com/0', cadeia), 'muitos_redirects')
// DNS rebinding: domínio permitido mas resolve para IP interno.
await rejeita(segue('https://loja.example.com/p', {}, async () => ['10.0.0.5']), 'ip_interno')
await rejeita(segue('https://loja.example.com/p', {}, async () => ['93.184.216.34', '127.0.0.1']), 'ip_interno')
await rejeita(segue('https://loja.example.com/p', {}, async () => []), 'dns_falhou')
await rejeita(segue('https://loja.example.com/p', {}, async () => { throw new Error('x') }), 'dns_falhou')
// Segundo salto aponta para domínio permitido que resolve para IP interno.
await rejeita(segue('https://curto.example.com/abc', { 'https://curto.example.com/abc': () => resp(302, 'https://loja.example.com/p') },
  async (h) => (h === 'loja.example.com' ? ['192.168.1.10'] : ['93.184.216.34'])), 'ip_interno')

// ── Limpeza de parâmetros de afiliado ────────────────────────
passa('shopee: só caminho', () => assert.equal(
  limparParametros(new URL('https://loja.example.com/Produto-i.123.456?af_siteid=9&utm_source=x&smtt=1#frag'), 'shopee').href,
  'https://loja.example.com/Produto-i.123.456'))
passa('awin: remove afiliado, mantém produto', () => assert.equal(
  limparParametros(new URL('https://loja.example.com/p?sku=77&color=azul&awc=123_abc&clickref=outro&utm_medium=aff&gclid=z&ref=fulano#x'), 'awin').href,
  'https://loja.example.com/p?sku=77&color=azul'))

// ── Rede sem API confirmada continua bloqueada ───────────────
await assert.rejects(geradores.shopee('https://x', 'abc', {}, () => undefined, fetch), /sem credenciais/); ok++
// Shopee: assinatura e corpo conforme o schema oficial (originUrl + subIds com o código do clique).
{
  let req
  const fakeShopee = async (url, init) => { req = { url, init }; return new Response(JSON.stringify({ data: { generateShortLink: { shortLink: 'https://s.shopee.com.br/abc' } } }), { status: 200 }) }
  const envS = (k) => ({ SHOPEE_APP_ID: '12345678901', SHOPEE_SECRET: 'segredo' })[k]
  const out = await geradores.shopee('https://shopee.com.br/Produto-i.1.2', 'abcdefghij012345', {}, envS, fakeShopee)
  assert.equal(out, 'https://s.shopee.com.br/abc')
  assert.equal(req.url, 'https://open-api.affiliate.shopee.com.br/graphql')
  const corpo = JSON.parse(req.init.body)
  assert.deepEqual(corpo.variables, { i: { originUrl: 'https://shopee.com.br/Produto-i.1.2', subIds: ['abcdefghij012345'] } })
  const m = req.init.headers.Authorization.match(/^SHA256 Credential=12345678901, Timestamp=(\d+), Signature=([0-9a-f]{64})$/)
  assert.ok(m, 'header de assinatura')
  const { createHash } = await import('node:crypto')
  assert.equal(m[2], createHash('sha256').update('12345678901' + m[1] + req.init.body + 'segredo').digest('hex'))
  // Resposta com erro da API não vira link.
  await assert.rejects(geradores.shopee('https://shopee.com.br/p', 'x', {}, envS, async () => new Response(JSON.stringify({ errors: [{ message: 'x' }] }), { status: 200 })), /sem shortLink/)
  ok += 2
}
await assert.rejects(geradores.awin('https://x', 'abc', { awin_mid: 1 }, () => undefined, fetch), /sem credenciais/); ok++
// Awin: corpo conforme a doc oficial, com o código como clickref.
let enviado
const fakeFetch = async (url, init) => { enviado = { url, body: JSON.parse(init.body) }; return new Response(JSON.stringify({ url: 'https://www.awin1.com/cread.php?x=1' }), { status: 200 }) }
const env = (k) => ({ AWIN_PUBLISHER_ID: '12345', AWIN_API_TOKEN: 'tok' })[k]
const link = await geradores.awin('https://loja.example.com/p', 'abcdefghij012345', { awin_mid: 999 }, env, fakeFetch)
assert.equal(link, 'https://www.awin1.com/cread.php?x=1')
assert.match(enviado.url, /^https:\/\/api\.awin\.com\/publishers\/12345\/linkbuilder\/generate\?accessToken=/)
assert.deepEqual(enviado.body, { advertiserId: 999, destinationUrl: 'https://loja.example.com/p', parameters: { clickref: 'abcdefghij012345' }, shorten: false })
ok++

console.log(`gerar-link: ${ok} tentativas de burla testadas, todas bloqueadas/corretas`)

import { GRUPOS, TIPOS, tituloCaso } from './format'

/**
 * Tudo que o visitante pode perguntar. Listas = "qualquer um destes" (OU); campos diferentes = E.
 * Chaves compostas seguem a API: municipio "UF|NOME", familia "MARCA|FAMILIA", modelo "MARCA|FAMILIA|MODELO".
 */
export type Filtros = {
  grupo: string[]
  tipo: string[]
  uf: string[]
  municipio: string[]
  marca: string[]
  familia: string[]
  modelo: string[]
  ano_min?: number
  ano_max?: number
  importado?: boolean
}

export const LISTAS = ['grupo', 'tipo', 'uf', 'municipio', 'marca', 'familia', 'modelo'] as const
export type CampoLista = (typeof LISTAS)[number]

export const VAZIO: Filtros = { grupo: [], tipo: [], uf: [], municipio: [], marca: [], familia: [], modelo: [] }

/** Dimensões agrupáveis na tabela, na ordem em que aparecem no seletor. */
export const DIMENSOES = ['marca', 'familia', 'modelo', 'ano', 'uf', 'municipio', 'grupo', 'tipo', 'importado'] as const
export type Dimensao = (typeof DIMENSOES)[number]

export const ROTULO_DIM: Record<string, string> = {
  grupo: 'Tipo', tipo: 'Subtipo', uf: 'Estado', municipio: 'Município', marca: 'Marca', familia: 'Modelo',
  modelo: 'Versão', ano: 'Ano de fabricação', importado: 'Origem',
}

export type Visao = { aba: string; agrupar: Dimensao[]; medidas: string[]; ordem: string; pagina: number }
export const ABAS = ['tabela', 'panorama', 'geografia', 'idade'] as const

const ehDim = (s: string): s is Dimensao => (DIMENSOES as readonly string[]).includes(s)

/** Filtros e estado da tela vivem na URL: qualquer pergunta vira um link compartilhável. */
export function lerUrl(): { f: Filtros; v: Visao } {
  const q = new URLSearchParams(window.location.search)
  const f: Filtros = { ...VAZIO }
  for (const k of LISTAS) f[k] = [...new Set(q.getAll(k).map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 50)
  const ano = (k: string) => {
    const n = Number(q.get(k))
    return Number.isInteger(n) && n >= 1900 && n <= 2100 ? n : undefined
  }
  f.ano_min = ano('de')
  f.ano_max = ano('ate')
  const imp = q.get('origem')
  f.importado = imp === 'importado' ? true : imp === 'nacional' ? false : undefined

  const aba = q.get('aba') ?? ''
  const agrupar = (q.get('agrupar') ?? 'marca,familia').split(',').filter(ehDim).slice(0, 4)
  const medidas = (q.get('medidas') ?? '').split(',').filter((m) => m === 'idade_media' || m === 'pct_importado')
  return {
    f,
    v: {
      aba: (ABAS as readonly string[]).includes(aba) ? aba : 'tabela',
      agrupar: agrupar.length ? agrupar : ['marca'],
      medidas,
      ordem: q.get('ordem') ?? '-total',
      pagina: Math.max(0, Number(q.get('pagina')) || 0),
    },
  }
}

export function gravarUrl(f: Filtros, v: Visao) {
  const q = new URLSearchParams()
  if (v.aba !== 'tabela') q.set('aba', v.aba)
  for (const k of LISTAS) for (const x of f[k]) q.append(k, x)
  if (f.ano_min) q.set('de', String(f.ano_min))
  if (f.ano_max) q.set('ate', String(f.ano_max))
  if (f.importado !== undefined) q.set('origem', f.importado ? 'importado' : 'nacional')
  q.set('agrupar', v.agrupar.join(','))
  if (v.medidas.length) q.set('medidas', v.medidas.join(','))
  if (v.ordem !== '-total') q.set('ordem', v.ordem)
  if (v.pagina) q.set('pagina', String(v.pagina))
  window.history.replaceState(null, '', `?${q}`)
}

/** Corpo do `q` da API: só o que tem valor. */
export function paraApi(f: Filtros): Record<string, unknown> {
  const q: Record<string, unknown> = {}
  for (const k of LISTAS) if (f[k].length) q[k] = f[k]
  if (f.ano_min) q.ano_min = f.ano_min
  if (f.ano_max) q.ano_max = f.ano_max
  if (f.importado !== undefined) q.importado = f.importado
  return q
}

export const temFiltro = (f: Filtros) =>
  LISTAS.some((k) => f[k].length > 0) || !!f.ano_min || !!f.ano_max || f.importado !== undefined

/** Um chip por valor de filtro, com rótulo legível e a ação que o remove. */
export type Chip = { id: string; campo: string; texto: string; remover: (f: Filtros) => Filtros }

export function chips(f: Filtros, nomeUf: (s: string) => string): Chip[] {
  const out: Chip[] = []
  const tira = (k: CampoLista, v: string) => (g: Filtros) => ({ ...g, [k]: g[k].filter((x) => x !== v) })
  for (const v of f.grupo) out.push({ id: `grupo:${v}`, campo: 'Tipo', texto: GRUPOS[v] ?? v, remover: tira('grupo', v) })
  for (const v of f.tipo) out.push({ id: `tipo:${v}`, campo: 'Subtipo', texto: TIPOS[v] ?? v, remover: tira('tipo', v) })
  for (const v of f.marca) out.push({ id: `marca:${v}`, campo: 'Marca', texto: v, remover: tira('marca', v) })
  for (const v of f.familia) {
    const [m, fam] = v.split('|')
    out.push({ id: `familia:${v}`, campo: 'Modelo', texto: `${fam} (${m})`, remover: tira('familia', v) })
  }
  for (const v of f.modelo) {
    const [m, , mod] = v.split('|')
    out.push({ id: `modelo:${v}`, campo: 'Versão', texto: `${mod} (${m})`, remover: tira('modelo', v) })
  }
  for (const v of f.uf) out.push({ id: `uf:${v}`, campo: 'Estado', texto: tituloCaso(nomeUf(v)), remover: tira('uf', v) })
  for (const v of f.municipio) {
    const [uf, nome] = v.split('|')
    out.push({ id: `municipio:${v}`, campo: 'Município', texto: `${tituloCaso(nome)} (${uf})`, remover: tira('municipio', v) })
  }
  if (f.ano_min || f.ano_max) {
    const texto =
      f.ano_min && f.ano_max
        ? f.ano_min === f.ano_max ? String(f.ano_min) : `${f.ano_min} a ${f.ano_max}`
        : f.ano_min ? `de ${f.ano_min} em diante` : `até ${f.ano_max}`
    out.push({ id: 'ano', campo: 'Ano', texto, remover: (g) => ({ ...g, ano_min: undefined, ano_max: undefined }) })
  }
  if (f.importado !== undefined)
    out.push({ id: 'origem', campo: 'Origem', texto: f.importado ? 'Importados' : 'Nacionais', remover: (g) => ({ ...g, importado: undefined }) })
  return out
}

/** Adiciona um valor a uma lista sem repetir. */
export const adicionar = (f: Filtros, k: CampoLista, v: string): Filtros =>
  f[k].includes(v) ? f : { ...f, [k]: [...f[k], v] }

/** Remove acento e caixa: os nomes da fonte vêm em maiúsculas sem acento. */
export const normalizar = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().trim()

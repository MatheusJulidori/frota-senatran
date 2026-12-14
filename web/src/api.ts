import { useEffect, useState } from 'react'

export type Opcoes = {
  competencia: string
  grupos: { grupo: string; total: number }[]
  tipos: { grupo: string; tipo: string; total: number }[]
  ufs: { sigla: string; nome: string; regiao: string }[]
  anos: { min: number; max: number }
}

/** Uma linha de api.consulta: as dimensões agrupadas + total (+ medidas pedidas). */
export type Linha = {
  total: number
  uf?: string
  municipio?: string
  marca?: string
  familia?: string
  modelo?: string
  ano?: number | null
  importado?: boolean
  grupo?: string
  tipo?: string
  idade_media?: number | null
  pct_importado?: number | null
}
export type Consulta = { fonte: string; competencia: string; grupos: number; soma: number; linhas: Linha[] }

export type Indicadores = {
  total: number
  total_brasil: number
  competencia: string
  marcas?: number
  familias?: number
  modelos?: number
  municipios?: number
  idade_media?: number | null
  pct_importado?: number | null
  lider?: { marca: string; familia: string; total: number } | null
}

export type Sugestao = { termo: number; campo: string; chave: string; rotulo: string; contexto: string | null; total: number }

type Params = Record<string, string | number | undefined>

/** Erro da API com a dica do PostgREST (ex.: "refinar" quando o recorte é amplo demais). */
export class ApiError extends Error {
  constructor(message: string, readonly hint?: string) {
    super(message)
  }
}

async function rpc<T>(fn: string, params: Params, signal: AbortSignal): Promise<T> {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v))
  const r = await fetch(`/api/rpc/${fn}?${qs}`, { signal, headers: { Accept: 'application/json' } })
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string; hint?: string } | null
    if (body?.message?.includes('statement timeout'))
      throw new ApiError('A consulta demorou demais. Tente um recorte menor ou menos colunas de agrupamento.')
    if (r.status === 400 && body?.message) throw new ApiError(body.message, body.hint ?? undefined)
    throw new ApiError(`Não foi possível carregar os dados (HTTP ${r.status}).`)
  }
  return r.json() as Promise<T>
}

export type Estado<T> = { data?: T; loading: boolean; error?: ApiError }

/** Busca um endpoint; mantém o dado anterior enquanto recarrega (sem piscar a tela). */
export function useRpc<T>(fn: string, params: Params, enabled = true): Estado<T> {
  const key = JSON.stringify(params)
  const [state, setState] = useState<Estado<T>>({ loading: enabled })

  useEffect(() => {
    if (!enabled) return
    const ac = new AbortController()
    setState((s) => ({ ...s, loading: true, error: undefined }))
    rpc<T>(fn, JSON.parse(key) as Params, ac.signal)
      .then((data) => setState({ data, loading: false }))
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        const err = e instanceof ApiError ? e : new ApiError(e instanceof Error ? e.message : String(e))
        setState({ data: undefined, loading: false, error: err })
      })
    return () => ac.abort()
  }, [fn, key, enabled])

  return state
}

/** api.consulta / api.indicadores recebem um único JSON `q`: a URL inteira vira a chave de cache do proxy. */
export const useConsulta = (q: object, enabled = true) => useRpc<Consulta>('consulta', { q: JSON.stringify(q) }, enabled)
export const useIndicadores = (q: object) => useRpc<Indicadores>('indicadores', { q: JSON.stringify(q) })

/** Valor que acompanha a digitação com atraso: evita uma requisição por tecla. */
export function useDebounced<T>(value: T, ms = 180): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/** Até 500 linhas de uma consulta, sob demanda (exportação CSV). */
export async function baixarConsulta(q: object): Promise<Consulta> {
  return rpc<Consulta>('consulta', { q: JSON.stringify({ ...q, limite: 500, pagina: 0 }) }, new AbortController().signal)
}

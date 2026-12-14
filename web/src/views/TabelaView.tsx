import { useState } from 'react'
import { baixarConsulta, useConsulta, type Linha } from '../api'
import { adicionar, DIMENSOES, ROTULO_DIM, type Dimensao, type Filtros, type Visao } from '../filtros'
import { fmt, fmtAnos, fmtPct, GRUPOS, TIPOS, tituloCaso } from '../format'

const POR_PAGINA = 50

/** Mesma expansão que o servidor faz: município leva a UF; modelo e versão levam a marca (e a família). */
export function colunas(agrupar: Dimensao[]): string[] {
  const out: string[] = []
  for (const d of agrupar) {
    const parte = d === 'municipio' ? ['uf', 'municipio'] : d === 'familia' ? ['marca', 'familia'] : d === 'modelo' ? ['marca', 'familia', 'modelo'] : [d]
    for (const c of parte) if (!out.includes(c)) out.push(c)
  }
  return out
}

export function celula(c: string, l: Linha): string {
  const v = l[c as keyof Linha]
  if (c === 'uf' && !v) return 'Sem UF'
  if ((c === 'marca' || c === 'modelo') && v === '') return '(em branco)'
  if (c === 'municipio') return tituloCaso(String(v))
  if (c === 'grupo') return GRUPOS[String(v)] ?? String(v)
  if (c === 'tipo') return TIPOS[String(v)] ?? String(v)
  if (c === 'importado') return v ? 'Importado' : 'Nacional'
  if (c === 'ano') return v == null ? 'Sem ano' : String(v)
  if (c === 'familia' && v === '') return '(sem modelo)'
  return String(v ?? '')
}

/** Transforma uma linha da tabela em filtros: "quero ver só isto". */
function filtrarPorLinha(f: Filtros, l: Linha): Filtros {
  let g = f
  if (l.modelo !== undefined) g = adicionar(g, 'modelo', `${l.marca}|${l.familia}|${l.modelo}`)
  else if (l.familia !== undefined && l.familia !== '') g = adicionar(g, 'familia', `${l.marca}|${l.familia}`)
  else if (l.marca !== undefined) g = adicionar(g, 'marca', l.marca)
  // Linhas sem UF na fonte não viram filtro de lugar (não há valor para filtrar).
  if (l.municipio !== undefined && l.uf) g = adicionar(g, 'municipio', `${l.uf}|${l.municipio}`)
  else if (l.uf) g = adicionar(g, 'uf', l.uf)
  if (l.grupo !== undefined) g = adicionar(g, 'grupo', l.grupo)
  if (l.tipo !== undefined) g = adicionar(g, 'tipo', l.tipo)
  if (l.ano != null) g = { ...g, ano_min: l.ano, ano_max: l.ano }
  if (l.importado !== undefined) g = { ...g, importado: l.importado }
  return g
}

const MEDIDAS = [
  { id: 'idade_media', rotulo: 'Idade média' },
  { id: 'pct_importado', rotulo: '% importados' },
]

type Props = { q: Record<string, unknown>; f: Filtros; setF: (f: Filtros) => void; v: Visao; setV: (p: Partial<Visao>) => void }

export function TabelaView({ q, f, setF, v, setV }: Props) {
  const cols = colunas(v.agrupar)
  const ordemValida = ['total', ...cols, ...v.medidas].includes(v.ordem.replace(/^-/, '')) ? v.ordem : '-total'
  const consultaQ = { ...q, agrupar: v.agrupar, medidas: v.medidas, ordem: ordemValida, limite: POR_PAGINA, pagina: v.pagina }
  const res = useConsulta(consultaQ)
  const [exportando, setExportando] = useState(false)

  const d = res.data
  const paginas = d ? Math.max(1, Math.ceil(d.grupos / POR_PAGINA)) : 1
  // Barra de participação relativa à maior linha da página: com 15 mil linhas, 0,3% sumiria numa escala de 100%.
  const maiorShare = d && d.soma ? Math.max(...d.linhas.map((l) => l.total / d.soma), 1e-9) : 1

  const alternarDim = (dim: Dimensao) => {
    const on = v.agrupar.includes(dim)
    if (on && v.agrupar.length === 1) return
    setV({ agrupar: on ? v.agrupar.filter((x) => x !== dim) : [...v.agrupar, dim], pagina: 0 })
  }
  const alternarMedida = (m: string) =>
    setV({ medidas: v.medidas.includes(m) ? v.medidas.filter((x) => x !== m) : [...v.medidas, m], pagina: 0 })

  const ordenar = (c: string) => {
    const texto = !['total', 'ano', 'idade_media', 'pct_importado'].includes(c)
    const atual = ordemValida.replace(/^-/, '')
    const desc = ordemValida.startsWith('-')
    setV({ ordem: atual === c ? (desc ? c : `-${c}`) : texto ? c : `-${c}`, pagina: 0 })
  }
  const ariaSort = (c: string) => {
    if (ordemValida.replace(/^-/, '') !== c) return 'none' as const
    return ordemValida.startsWith('-') ? ('descending' as const) : ('ascending' as const)
  }

  const exportar = async () => {
    setExportando(true)
    try {
      const r = await baixarConsulta(consultaQ)
      const cab = [...cols.map((c) => ROTULO_DIM[c] ?? c), 'Veículos', ...v.medidas.map((m) => MEDIDAS.find((x) => x.id === m)?.rotulo ?? m)]
      const esc = (s: string) => `"${s.replace(/"/g, '""')}"`
      const linhas = r.linhas.map((l) =>
        [...cols.map((c) => esc(celula(c, l))), String(l.total), ...v.medidas.map((m) => String(l[m as keyof Linha] ?? '').replace('.', ','))].join(';'),
      )
      // BOM + ";" : o Excel em português abre direto, com acentos e colunas certos.
      const blob = new Blob(['﻿' + [cab.map(esc).join(';'), ...linhas].join('\r\n')], { type: 'text/csv;charset=utf-8' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `frota-${v.agrupar.join('-')}.csv`
      a.click()
      URL.revokeObjectURL(a.href)
    } finally {
      setExportando(false)
    }
  }

  // Função, não componente: um componente criado no render remontaria o botão e perderia o foco.
  const th = (c: string, rotulo: string, num?: boolean) => (
    <th key={c} scope="col" className={num ? 'num' : undefined} aria-sort={ariaSort(c)}>
      <button type="button" className="th-sort" onClick={() => ordenar(c)}>
        {rotulo}
        <svg viewBox="0 0 10 10" aria-hidden="true" className={'sort-icon sort-' + ariaSort(c)}>
          <path d="M2 4l3-3 3 3M2 6l3 3 3-3" />
        </svg>
      </button>
    </th>
  )

  return (
    <div className="tabela-view">
      <div className="toolbar">
        <div className="toolbar-group" role="group" aria-labelledby="agrupar-rot">
          <span id="agrupar-rot" className="toolbar-label">Agrupar por</span>
          <div className="toggle-row">
            {DIMENSOES.map((dim) => {
              const pos = v.agrupar.indexOf(dim)
              return (
                <button
                  key={dim}
                  type="button"
                  className="toggle"
                  aria-pressed={pos >= 0}
                  disabled={pos < 0 && v.agrupar.length >= 4}
                  onClick={() => alternarDim(dim)}
                  title={pos < 0 && v.agrupar.length >= 4 ? 'No máximo 4 agrupamentos' : undefined}
                >
                  {pos >= 0 && <span className="toggle-order" aria-label={`posição ${pos + 1}`}>{pos + 1}</span>}
                  {ROTULO_DIM[dim]}
                </button>
              )
            })}
          </div>
        </div>
        <div className="toolbar-group" role="group" aria-labelledby="medidas-rot">
          <span id="medidas-rot" className="toolbar-label">Colunas</span>
          <div className="toggle-row">
            {MEDIDAS.map((m) => (
              <button key={m.id} type="button" className="toggle" aria-pressed={v.medidas.includes(m.id)} onClick={() => alternarMedida(m.id)}>
                {m.rotulo}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="table-meta">
        <p aria-live="polite">
          {d ? (
            <>
              <strong>{fmt(d.grupos)}</strong> {d.grupos === 1 ? 'linha' : 'linhas'}, somando <strong>{fmt(d.soma)}</strong> veículos
            </>
          ) : res.loading ? 'Carregando…' : ' '}
        </p>
        <button type="button" className="btn" onClick={exportar} disabled={!d || exportando || d.grupos === 0}>
          {exportando ? 'Exportando…' : 'Exportar CSV'}
          {d && d.grupos > 500 && <span className="btn-note"> (500 primeiras)</span>}
        </button>
      </div>

      {res.error ? (
        <div className="state state-error" role="alert">
          <p className="state-title">{res.error.hint === 'refinar' ? 'Recorte amplo demais para cruzar com município' : 'Não deu para montar a tabela'}</p>
          <p>{res.error.message}</p>
          {v.agrupar.includes('municipio') && v.agrupar.length > 1 && (
            <button type="button" className="btn" onClick={() => setV({ agrupar: v.agrupar.filter((x) => x !== 'municipio'), pagina: 0 })}>
              Agrupar sem município
            </button>
          )}
        </div>
      ) : d && d.grupos === 0 ? (
        <div className="state">
          <p className="state-title">Nenhum veículo com esses filtros</p>
          <p>Tire um dos filtros acima ou amplie o intervalo de anos.</p>
        </div>
      ) : (
        <div className={'table-wrap table-scroll' + (res.loading && d ? ' is-loading' : '')}>
          <table className="data">
            <caption className="sr-only">Veículos agrupados por {v.agrupar.map((x) => ROTULO_DIM[x]).join(', ')}</caption>
            <thead>
              <tr>
                {cols.map((c) => th(c, ROTULO_DIM[c] ?? c, c === 'ano'))}
                {th('total', 'Veículos', true)}
                <th scope="col" className="num">% do recorte</th>
                {v.medidas.map((m) => th(m, MEDIDAS.find((x) => x.id === m)!.rotulo, true))}
                <th scope="col"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {!d
                ? Array.from({ length: 8 }, (_, i) => (
                    <tr key={i} aria-hidden="true">
                      <td colSpan={cols.length + 3 + v.medidas.length}><span className="skeleton skeleton-line" /></td>
                    </tr>
                  ))
                : d.linhas.map((l, i) => {
                    const share = d.soma ? l.total / d.soma : 0
                    return (
                      <tr key={cols.map((c) => String(l[c as keyof Linha])).join('|') + i}>
                        {cols.map((c) => (
                          <td key={c} className={c === 'ano' ? 'num' : c === 'modelo' ? 'cell-wrap' : undefined}>{celula(c, l)}</td>
                        ))}
                        <td className="num strong">{fmt(l.total)}</td>
                        <td className="num share-cell">
                          <span className="share-bar" style={{ width: `${Math.max((share / maiorShare) * 100, 1)}%` }} aria-hidden="true" />
                          <span>{fmtPct(share)}</span>
                        </td>
                        {v.medidas.map((m) => {
                          const x = l[m as keyof Linha] as number | null | undefined
                          return <td key={m} className="num">{x == null ? '—' : m === 'idade_media' ? fmtAnos(x) : fmtPct(x)}</td>
                        })}
                        <td className="row-action">
                          <button type="button" className="btn-text" onClick={() => setF(filtrarPorLinha(f, l))}
                            aria-label={`Filtrar por ${cols.map((c) => celula(c, l)).join(', ')}`}>
                            Filtrar
                          </button>
                        </td>
                      </tr>
                    )
                  })}
            </tbody>
          </table>
        </div>
      )}

      {d && paginas > 1 && (
        <nav className="pager" aria-label="Páginas da tabela">
          <button type="button" className="btn" disabled={v.pagina === 0} onClick={() => setV({ pagina: v.pagina - 1 })}>Anterior</button>
          <span>Página {fmt(v.pagina + 1)} de {fmt(paginas)}</span>
          <button type="button" className="btn" disabled={v.pagina + 1 >= paginas || v.pagina >= 2000} onClick={() => setV({ pagina: v.pagina + 1 })}>Próxima</button>
        </nav>
      )}
    </div>
  )
}

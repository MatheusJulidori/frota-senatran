import { useEffect, useId, useState } from 'react'
import type { Opcoes } from '../api'
import { adicionar, chips, temFiltro, VAZIO, type Filtros } from '../filtros'
import { GRUPOS, TIPOS, tituloCaso } from '../format'

/** Filtros ativos como chips removíveis + painel "Mais filtros" com os controles explícitos. */
export function FilterBar({ f, setF, opcoes }: { f: Filtros; setF: (f: Filtros) => void; opcoes?: Opcoes }) {
  const [painel, setPainel] = useState(false)
  const id = useId()
  const nomeUf = (s: string) => opcoes?.ufs.find((u) => u.sigla === s)?.nome ?? s
  const lista = chips(f, nomeUf)
  const anos = opcoes?.anos ?? { min: 1926, max: new Date().getFullYear() }

  return (
    <div className="filterbar">
      <div className="chips" aria-live="polite">
        {lista.length === 0 && <span className="chips-empty">Sem filtros: toda a frota do Brasil.</span>}
        {lista.map((c) => (
          <button key={c.id} type="button" className="chip" onClick={() => setF(c.remover(f))} aria-label={`Remover filtro ${c.campo}: ${c.texto}`}>
            <span className="chip-field">{c.campo}</span>
            <span className="chip-value">{c.texto}</span>
            <svg viewBox="0 0 12 12" aria-hidden="true" className="chip-x"><path d="M3 3l6 6M9 3l-6 6" /></svg>
          </button>
        ))}
        {temFiltro(f) && (
          <button type="button" className="btn-text" onClick={() => setF(VAZIO)}>
            Limpar tudo
          </button>
        )}
        <button
          type="button"
          className="btn-text filterbar-toggle"
          aria-expanded={painel}
          aria-controls={`${id}-panel`}
          onClick={() => setPainel((p) => !p)}
        >
          {painel ? 'Fechar filtros' : 'Mais filtros'}
        </button>
      </div>

      {painel && (
        <div id={`${id}-panel`} className="panel">
          <fieldset className="panel-group">
            <legend>Tipo de veículo</legend>
            <div className="toggle-row">
              {(opcoes?.grupos ?? []).map((g) => {
                const on = f.grupo.includes(g.grupo)
                return (
                  <button
                    key={g.grupo}
                    type="button"
                    className="toggle"
                    aria-pressed={on}
                    onClick={() => setF({ ...f, grupo: on ? f.grupo.filter((x) => x !== g.grupo) : [...f.grupo, g.grupo] })}
                  >
                    {GRUPOS[g.grupo] ?? g.grupo}
                  </button>
                )
              })}
            </div>
          </fieldset>

          <label className="panel-field">
            <span>Subtipo</span>
            <select value="" onChange={(e) => e.target.value && setF(adicionar(f, 'tipo', e.target.value))}>
              <option value="">Adicionar subtipo…</option>
              {(opcoes?.tipos ?? [])
                .filter((t) => t.tipo !== 'NAO_CLASSIFICADO' && (f.grupo.length === 0 || f.grupo.includes(t.grupo)))
                .map((t) => (
                  <option key={t.tipo} value={t.tipo} disabled={f.tipo.includes(t.tipo)}>
                    {TIPOS[t.tipo] ?? t.tipo}
                  </option>
                ))}
            </select>
          </label>

          <label className="panel-field">
            <span>Estado</span>
            <select value="" onChange={(e) => e.target.value && setF(adicionar(f, 'uf', e.target.value))}>
              <option value="">Adicionar estado…</option>
              {(opcoes?.ufs ?? []).map((u) => (
                <option key={u.sigla} value={u.sigla} disabled={f.uf.includes(u.sigla)}>
                  {u.sigla}, {tituloCaso(u.nome)}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="panel-group">
            <legend>Ano de fabricação</legend>
            <div className="range-row">
              <AnoInput rotulo="De" valor={f.ano_min} min={anos.min} max={anos.max} onCommit={(n) => setF({ ...f, ano_min: n })} />
              <span aria-hidden="true">a</span>
              <AnoInput rotulo="Até" valor={f.ano_max} min={anos.min} max={anos.max} onCommit={(n) => setF({ ...f, ano_max: n })} />
            </div>
          </fieldset>

          <fieldset className="panel-group">
            <legend>Origem</legend>
            <div className="segmented" role="radiogroup" aria-label="Origem">
              {([['Todas', undefined], ['Nacionais', false], ['Importados', true]] as const).map(([rot, v]) => (
                <button key={rot} type="button" role="radio" aria-checked={f.importado === v} onClick={() => setF({ ...f, importado: v })}>
                  {rot}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </div>
  )
}

/** Campo de ano: edita livre e só aplica (com limites) ao sair do campo ou com Enter. */
function AnoInput(p: { rotulo: string; valor?: number; min: number; max: number; onCommit: (n?: number) => void }) {
  const [txt, setTxt] = useState(p.valor ? String(p.valor) : '')
  useEffect(() => setTxt(p.valor ? String(p.valor) : ''), [p.valor])
  const commit = () => {
    const n = Number(txt)
    const v = txt.trim() === '' || !Number.isInteger(n) ? undefined : Math.min(p.max, Math.max(p.min, n))
    setTxt(v ? String(v) : '')
    if (v !== p.valor) p.onCommit(v)
  }
  return (
    <label>
      <span className="sr-only">{p.rotulo}</span>
      <input
        type="number" inputMode="numeric" name={`ano_${p.rotulo}`} autoComplete="off"
        placeholder={`${p.rotulo} ${p.rotulo === 'De' ? p.min : p.max}`} min={p.min} max={p.max}
        value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  )
}

import type { Estado, Indicadores } from '../api'
import { fmt, fmtAnos, fmtCurto, fmtParte, fmtPct, tituloCaso } from '../format'

type Tile = { rotulo: string; valor?: string; nota?: string; titulo?: string }

/** Cartões de números do recorte. Um indicador que a API não pôde calcular mostra "—" com o motivo. */
export function Kpis({ ind }: { ind: Estado<Indicadores> }) {
  const d = ind.data
  const indisponivel = 'Combine com município, marca, modelo ou um intervalo curto de anos para calcular.'
  const tiles: Tile[] = [
    {
      rotulo: 'Veículos no recorte',
      valor: d && fmt(d.total),
      nota: d && d.total_brasil ? `${fmtParte(d.total / d.total_brasil)} da frota do Brasil` : undefined,
    },
    { rotulo: 'Marcas', valor: d?.marcas !== undefined ? fmt(d.marcas) : undefined },
    {
      rotulo: 'Modelos',
      valor: d?.familias !== undefined ? fmt(d.familias) : undefined,
      nota: d?.modelos !== undefined ? `${fmt(d.modelos)} versões` : undefined,
    },
    {
      rotulo: 'Municípios',
      valor: d && (d.municipios !== undefined ? fmt(d.municipios) : '—'),
      nota: d && d.municipios === undefined ? 'Indisponível para este recorte' : 'com ao menos um veículo',
      titulo: d && d.municipios === undefined ? indisponivel : undefined,
    },
    {
      rotulo: 'Idade média',
      valor: d && (d.idade_media != null ? fmtAnos(d.idade_media) : '—'),
      nota: 'desde a fabricação',
    },
    {
      rotulo: 'Importados',
      valor: d && (d.pct_importado != null ? fmtPct(d.pct_importado) : '—'),
      nota: d?.pct_importado != null ? `${fmtCurto(Math.round(d.total * d.pct_importado))} veículos` : undefined,
    },
    {
      rotulo: 'Modelo mais comum',
      valor: d && (d.lider ? d.lider.familia : '—'),
      nota: d?.lider ? `${tituloCaso(d.lider.marca)}, ${fmtCurto(d.lider.total)}` : undefined,
    },
  ]

  return (
    <section className={'kpis' + (ind.loading ? ' is-loading' : '')} aria-label="Indicadores do recorte" aria-busy={ind.loading}>
      {ind.error && <p className="error" role="alert">{ind.error.message}</p>}
      {tiles.map((t) => (
        <div key={t.rotulo} className="kpi" title={t.titulo}>
          <p className="kpi-label">{t.rotulo}</p>
          {t.valor === undefined ? <p className="kpi-value skeleton" aria-hidden="true">&nbsp;</p> : <p className="kpi-value">{t.valor}</p>}
          <p className="kpi-note">{t.nota ?? ' '}</p>
        </div>
      ))}
    </section>
  )
}

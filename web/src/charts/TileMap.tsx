import { fmt, fmtPct } from '../format'
import { useTooltip } from './Tooltip'

/**
 * Brasil em blocos: um quadrado por UF, na posição aproximada do mapa (coluna, linha).
 * Áreas iguais de propósito: num mapa real o Amazonas some com a cor e o DF some com o tamanho.
 */
const GRADE: Record<string, [number, number]> = {
  RR: [1, 0], AP: [2, 0],
  AM: [1, 1], PA: [2, 1], MA: [3, 1], CE: [4, 1], RN: [5, 1],
  AC: [0, 2], RO: [1, 2], MT: [2, 2], TO: [3, 2], PI: [4, 2], PB: [5, 2],
  MS: [2, 3], GO: [3, 3], BA: [4, 3], PE: [5, 3],
  SP: [2, 4], DF: [3, 4], MG: [4, 4], AL: [5, 4],
  PR: [2, 5], RJ: [3, 5], ES: [4, 5], SE: [5, 5],
  SC: [2, 6],
  RS: [2, 7],
}
const COLS = 6
const ROWS = 8

/** 5 classes por quantis do próprio recorte: a cor mostra a ordem, o número exato está no tooltip e na tabela. */
function classes(valores: number[]) {
  const s = [...valores].sort((a, b) => a - b)
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
  return [q(0.2), q(0.4), q(0.6), q(0.8)]
}

type Props = {
  dados: { uf: string; nome: string; total: number }[]
  total: number
  selecionadas: string[]
  onSelect: (uf: string) => void
}

export function TileMap({ dados, total, selecionadas, onSelect }: Props) {
  const tip = useTooltip()
  const por = new Map(dados.map((d) => [d.uf, d]))
  const cortes = classes(dados.map((d) => d.total))
  const classe = (v: number) => 1 + cortes.filter((c) => v > c).length

  const fmtCorte = (n: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  const legenda = [`até ${fmtCorte(cortes[0])}`, ...cortes.slice(0, 3).map((c, i) => `${fmtCorte(c)} a ${fmtCorte(cortes[i + 1])}`), `acima de ${fmtCorte(cortes[3])}`]

  return (
    <div className="tilemap">
      <div className="tilemap-grid" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${ROWS}, auto)` }}>
        {Object.entries(GRADE).map(([uf, [c, r]]) => {
          const d = por.get(uf)
          const v = d?.total ?? 0
          const k = d ? classe(v) : 0
          const sel = selecionadas.includes(uf)
          const dim = selecionadas.length > 0 && !sel
          const share = total ? fmtPct(v / total) : ''
          const show = (el: HTMLElement) =>
            tip.show(el, [
              { strong: fmt(v), muted: d?.nome ?? uf },
              ...(share ? [{ strong: share, muted: 'do recorte' }] : []),
            ])
          return (
            <button
              key={uf}
              type="button"
              className={`tile seq-${k}` + (sel ? ' is-selected' : '') + (dim ? ' is-dim' : '')}
              style={{ gridColumn: c + 1, gridRow: r + 1 }}
              aria-pressed={sel}
              aria-label={`${d?.nome ?? uf}: ${fmt(v)} veículos${share ? `, ${share} do recorte` : ''}`}
              onClick={() => onSelect(uf)}
              onPointerEnter={(e) => show(e.currentTarget)}
              onPointerLeave={tip.hide}
              onFocus={(e) => show(e.currentTarget)}
              onBlur={tip.hide}
            >
              <span className="tile-uf">{uf}</span>
              <span className="tile-share">{share}</span>
            </button>
          )
        })}
      </div>
      {dados.length > 0 && (
      <ol className="seq-legend" aria-label="Legenda: veículos por estado">
        {legenda.map((t, i) => (
          <li key={t}>
            <span className={`seq-swatch seq-${i + 1}`} aria-hidden="true" />
            {t}
          </li>
        ))}
      </ol>
      )}
      {tip.node}
    </div>
  )
}

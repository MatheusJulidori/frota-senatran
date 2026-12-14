import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { fmt, fmtCompacto } from '../format'
import { useTooltip } from './Tooltip'

export type Coluna = { x: number; y: number }

const H = 220
const AXIS = 24
const PAD = { left: 52, right: 8, top: 12 }

function niceStep(max: number, ticks = 4) {
  const raw = max / ticks
  const mag = 10 ** Math.floor(Math.log10(raw || 1))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag
}

/**
 * Colunas por ano: uma série, cor única, 2px de respiro entre barras, ponta superior com 4px de raio.
 * `destaque` pinta as colunas de uma faixa (ex.: até 5 anos) e esmaece as demais.
 */
export function ColumnChart({ pontos, ariaLabel, rotulo, destaque }: {
  pontos: Coluna[]
  ariaLabel: string
  rotulo: (x: number) => string
  destaque?: (x: number) => boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(720)
  const [ativo, setAtivo] = useState<number | null>(null)
  const tip = useTooltip()

  // O wrapper com a ref é renderizado sempre (ver Known traps: ResizeObserver e retorno antecipado).
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const geo = useMemo(() => {
    if (!pontos.length) return null
    const step = niceStep(Math.max(...pontos.map((p) => p.y)))
    const yMax = Math.ceil(Math.max(...pontos.map((p) => p.y)) / step) * step || 1
    const plotW = width - PAD.left - PAD.right
    const slot = plotW / pontos.length
    const gap = Math.min(2, slot * 0.25)
    const sy = (y: number) => PAD.top + H - (y / yMax) * H
    const yTicks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step)
    const span = pontos.length
    const cada = span > 60 ? 10 : span > 25 ? 5 : span > 10 ? 2 : 1
    return { slot, gap, sy, yTicks, cada }
  }, [pontos, width])

  const activate = (i: number, svg: SVGSVGElement) => {
    if (!geo) return
    setAtivo(i)
    const p = pontos[i]
    const r = svg.getBoundingClientRect()
    tip.show(svg, [{ strong: fmt(p.y), muted: rotulo(p.x) }], {
      x: r.left + PAD.left + geo.slot * (i + 0.5),
      y: r.top + geo.sy(p.y),
    })
  }
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const cur = ativo ?? pontos.length - 1
    activate(Math.min(pontos.length - 1, Math.max(0, cur + (e.key === 'ArrowRight' ? 1 : -1))), e.currentTarget)
  }
  const clear = () => {
    setAtivo(null)
    tip.hide()
  }

  return (
    <div ref={wrap} className="colchart">
      {!geo ? (
        <p className="empty">Sem dados de ano para este recorte.</p>
      ) : (
        <svg
          width={width}
          height={PAD.top + H + AXIS}
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const i = Math.floor((e.clientX - r.left - PAD.left) / geo.slot)
            if (i >= 0 && i < pontos.length) activate(i, e.currentTarget)
          }}
          onPointerLeave={clear}
          onKeyDown={onKey}
          onBlur={clear}
        >
          {geo.yTicks.map((t) => (
            <g key={t}>
              <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={geo.sy(t)} y2={geo.sy(t)} />
              <text className="tick" x={PAD.left - 8} y={geo.sy(t)} dy="0.32em" textAnchor="end">{fmtCompacto(t)}</text>
            </g>
          ))}
          {pontos.map((p, i) => {
            const x = PAD.left + geo.slot * i + geo.gap / 2
            const w = Math.max(1, geo.slot - geo.gap)
            const y = geo.sy(p.y)
            const h = PAD.top + H - y
            const r = Math.min(4, w / 2, h)
            const fora = destaque ? !destaque(p.x) : false
            // Retângulo com só os cantos de cima arredondados: a base fica reta, ancorada no eixo.
            const d = `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
            return <path key={p.x} d={d} className={'col' + (fora ? ' is-dim' : '') + (ativo === i ? ' is-active' : '')} />
          })}
          <line className="baseline" x1={PAD.left} x2={width - PAD.right} y1={geo.sy(0)} y2={geo.sy(0)} />
          {pontos.map((p, i) =>
            p.x % geo.cada === 0 ? (
              <text key={p.x} className="tick" x={PAD.left + geo.slot * (i + 0.5)} y={PAD.top + H + 16} textAnchor="middle">{p.x}</text>
            ) : null,
          )}
        </svg>
      )}
      {tip.node}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { fmt, fmtCompacto } from '../format'
import { useTooltip } from './Tooltip'

export type Point = { x: number; y: number }

const H = 240 // altura da área de plotagem
const AXIS = 28 // faixa do eixo X (fica dentro do container, sem rolagem)
const PAD = { left: 52, right: 64, top: 12 }

/** Passo "redondo" para os ticks do eixo Y (1, 2, 5 × 10^n). */
function niceStep(max: number, ticks = 4) {
  const raw = max / ticks
  const mag = 10 ** Math.floor(Math.log10(raw || 1))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag
}

/** Linha única: 2px, área a 10%, ponto final rotulado, crosshair + tooltip (mouse e setas do teclado). */
export function LineChart({ points, ariaLabel }: { points: Point[]; ariaLabel: string }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(720)
  const [active, setActive] = useState<number | null>(null)
  const tip = useTooltip()

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const geo = useMemo(() => {
    if (points.length === 0) return null
    const x0 = points[0].x
    const x1 = points[points.length - 1].x
    const step = niceStep(Math.max(...points.map((p) => p.y)))
    const yMax = Math.ceil(Math.max(...points.map((p) => p.y)) / step) * step || 1
    const plotW = width - PAD.left - PAD.right
    const sx = (x: number) => PAD.left + (x1 === x0 ? plotW / 2 : ((x - x0) / (x1 - x0)) * plotW)
    const sy = (y: number) => PAD.top + H - (y / yMax) * H
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join('')
    const area = `${line}L${sx(x1).toFixed(1)},${sy(0)}L${sx(x0).toFixed(1)},${sy(0)}Z`
    const yTicks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step)
    const span = x1 - x0
    const xStep = span > 60 ? 10 : span > 25 ? 5 : span > 10 ? 2 : 1
    const xTicks: number[] = []
    for (let x = Math.ceil(x0 / xStep) * xStep; x <= x1; x += xStep) xTicks.push(x)
    return { sx, sy, line, area, yTicks, xTicks }
  }, [points, width])

  // O wrapper sempre existe (mesmo sem dados) para o ResizeObserver medir a largura real.
  if (!geo)
    return (
      <div ref={wrap} className="linechart">
        <p className="empty">Sem dados de ano para este recorte.</p>
      </div>
    )

  const last = points[points.length - 1]

  const activate = (i: number, svg: SVGSVGElement) => {
    setActive(i)
    const p = points[i]
    const r = svg.getBoundingClientRect()
    tip.show(svg, [{ strong: fmt(p.y), muted: `fabricados em ${p.x}` }], {
      x: r.left + geo.sx(p.x),
      y: r.top + geo.sy(p.y),
    })
  }

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - r.left
    let best = 0
    for (let i = 1; i < points.length; i++)
      if (Math.abs(geo.sx(points[i].x) - px) < Math.abs(geo.sx(points[best].x) - px)) best = i
    activate(best, e.currentTarget)
  }

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const cur = active ?? points.length - 1
    activate(Math.min(points.length - 1, Math.max(0, cur + (e.key === 'ArrowRight' ? 1 : -1))), e.currentTarget)
  }

  const clear = () => {
    setActive(null)
    tip.hide()
  }

  const a = active !== null ? points[active] : null

  return (
    <div ref={wrap} className="linechart">
      <svg
        width={width}
        height={PAD.top + H + AXIS}
        role="img"
        aria-label={ariaLabel}
        tabIndex={0}
        onPointerMove={onMove}
        onPointerLeave={clear}
        onKeyDown={onKey}
        onBlur={clear}
      >
        {geo.yTicks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={geo.sy(t)} y2={geo.sy(t)} />
            <text className="tick" x={PAD.left - 8} y={geo.sy(t)} dy="0.32em" textAnchor="end">
              {fmtCompacto(t)}
            </text>
          </g>
        ))}
        <line className="baseline" x1={PAD.left} x2={width - PAD.right} y1={geo.sy(0)} y2={geo.sy(0)} />
        {geo.xTicks.map((t) => (
          <text key={t} className="tick" x={geo.sx(t)} y={PAD.top + H + 18} textAnchor="middle">
            {t}
          </text>
        ))}
        <path className="area" d={geo.area} />
        <path className="line" d={geo.line} />
        {a && <line className="crosshair" x1={geo.sx(a.x)} x2={geo.sx(a.x)} y1={PAD.top} y2={PAD.top + H} />}
        <circle className="dot" cx={geo.sx(last.x)} cy={geo.sy(last.y)} r={4} />
        <text className="end-label" x={geo.sx(last.x) + 8} y={geo.sy(last.y)} dy="0.32em">
          {fmtCompacto(last.y)}
        </text>
        {a && <circle className="dot" cx={geo.sx(a.x)} cy={geo.sy(a.y)} r={4} />}
      </svg>
      {tip.node}
    </div>
  )
}

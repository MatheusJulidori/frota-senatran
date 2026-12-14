import { useCallback, useState, type ReactNode } from 'react'

export type TipRow = { strong: string; muted: string }
type TipState = { x: number; y: number; rows: TipRow[] } | null

/**
 * Tooltip único, posicionado em relação ao elemento (funciona com mouse e teclado).
 * Texto entra como filho React (escapado), nunca como HTML: os nomes vêm da API.
 */
export function useTooltip() {
  const [tip, setTip] = useState<TipState>(null)

  const show = useCallback((el: Element, rows: TipRow[], at?: { x: number; y: number }) => {
    const r = el.getBoundingClientRect()
    setTip({ x: at?.x ?? r.left + r.width / 2, y: at?.y ?? r.top, rows })
  }, [])
  const hide = useCallback(() => setTip(null), [])

  const node: ReactNode = tip && (
    <div className="tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
      {tip.rows.map((r, i) => (
        <div key={i} className="tooltip-row">
          {r.strong && <strong>{r.strong}</strong>}
          <span>{r.muted}</span>
        </div>
      ))}
    </div>
  )

  return { show, hide, node }
}

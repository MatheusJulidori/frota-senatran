import { fmt, fmtPct } from '../format'
import { useTooltip } from './Tooltip'

export type BarItem = { key: string; label: string; value: number; hint?: string }

type Props = {
  items: BarItem[]
  /** Itens em foco: os demais ficam em cinza (ênfase, não cor por ranking). */
  selected?: string[]
  onSelect?: (key: string) => void
  /** Base para o percentual do tooltip (ex.: total do recorte). */
  total?: number
  /** Formato do valor na ponta da barra (padrão: inteiro). */
  formatar?: (n: number) => string
  ariaLabel: string
}

/** Barras horizontais: uma série, cor única, valor na ponta, clicáveis para filtrar. */
export function BarList({ items, selected = [], onSelect, total, formatar = fmt, ariaLabel }: Props) {
  const tip = useTooltip()
  const max = Math.max(1e-9, ...items.map((i) => i.value))

  if (items.length === 0) return <p className="empty">Nada para mostrar neste recorte.</p>

  return (
    // Lista com botões dentro: role="listitem" no próprio <button> apagaria o papel de botão.
    <div>
    <ul className="barlist" aria-label={ariaLabel}>
      {items.map((it) => {
        const dim = selected.length > 0 && !selected.includes(it.key)
        const share = total ? fmtPct(it.value / total) : undefined
        const show = (el: HTMLElement) =>
          tip.show(el, [
            { strong: formatar(it.value), muted: it.label },
            ...(share ? [{ strong: share, muted: 'do recorte' }] : []),
            ...(it.hint ? [{ strong: '', muted: it.hint }] : []),
          ])
        const Tag = onSelect ? 'button' : 'div'
        return (
          <li key={it.key}>
            <Tag
              {...(onSelect ? { type: 'button' as const, onClick: () => onSelect(it.key), 'aria-pressed': selected.includes(it.key) } : {})}
              className={'bar-row' + (dim ? ' is-dim' : '') + (selected.includes(it.key) ? ' is-selected' : '') + (onSelect ? ' is-action' : '')}
              aria-label={onSelect ? `${it.label}: ${formatar(it.value)}${share ? ` (${share})` : ''}` : undefined}
              onPointerEnter={(e) => show(e.currentTarget)}
              onPointerLeave={tip.hide}
              onFocus={(e) => show(e.currentTarget)}
              onBlur={tip.hide}
            >
              <span className="bar-label" title={it.label}>{it.label}</span>
              <span className="bar-track">
                <span className="bar" style={{ width: `${(it.value / max) * 100}%` }} />
                <span className="bar-value">{formatar(it.value)}</span>
              </span>
            </Tag>
          </li>
        )
      })}
    </ul>
    {tip.node}
    </div>
  )
}

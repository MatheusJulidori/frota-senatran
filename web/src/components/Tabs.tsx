import { useRef, type KeyboardEvent } from 'react'

export type Aba = { id: string; rotulo: string }

/** Abas ARIA: setas movem e ativam, Home/End vão às pontas; só a aba ativa entra no Tab. */
export function Tabs({ abas, ativa, onChange }: { abas: Aba[]; ativa: string; onChange: (id: string) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = abas.length
    const alvo =
      e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (alvo < 0) return
    e.preventDefault()
    onChange(abas[alvo].id)
    refs.current[alvo]?.focus()
  }
  return (
    <div className="tabs" role="tablist" aria-label="Visões">
      {abas.map((a, i) => (
        <button
          key={a.id}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="tab"
          id={`tab-${a.id}`}
          aria-selected={a.id === ativa}
          aria-controls="resultados"
          tabIndex={a.id === ativa ? 0 : -1}
          className="tab"
          onClick={() => onChange(a.id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {a.rotulo}
        </button>
      ))}
    </div>
  )
}

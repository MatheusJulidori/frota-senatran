import { useState, type ReactNode } from 'react'
import { fmt } from '../format'

export type Coluna<T> = { titulo: string; valor: (r: T) => string | number; numero?: boolean }

type Props<T> = {
  titulo: string
  subtitulo?: ReactNode
  carregando?: boolean
  erro?: string
  /** Versão em tabela do mesmo dado: todo gráfico tem uma (acessibilidade e conferência). */
  tabela?: { linhas: T[]; colunas: Coluna<T>[] }
  children: ReactNode
  largo?: boolean
}

export function Card<T>({ titulo, subtitulo, carregando, erro, tabela, children, largo }: Props<T>) {
  const [verTabela, setVerTabela] = useState(false)
  return (
    <section className={'card' + (largo ? ' card-wide' : '')} aria-busy={carregando}>
      <header className="card-head">
        <div>
          <h2>{titulo}</h2>
          {subtitulo && <p className="card-sub">{subtitulo}</p>}
        </div>
        {tabela && (
          <button type="button" className="btn-text" aria-pressed={verTabela} onClick={() => setVerTabela((v) => !v)}>
            {verTabela ? 'Ver gráfico' : 'Ver tabela'}
          </button>
        )}
      </header>
      {erro && <p className="error" role="alert">{erro}</p>}
      <div className={'card-body' + (carregando ? ' is-loading' : '')}>
        {verTabela && tabela ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {tabela.colunas.map((c) => (
                    <th key={c.titulo} className={c.numero ? 'num' : undefined}>{c.titulo}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tabela.linhas.map((l, i) => (
                  <tr key={i}>
                    {tabela.colunas.map((c) => {
                      const v = c.valor(l)
                      return (
                        <td key={c.titulo} className={c.numero ? 'num' : undefined}>
                          {typeof v === 'number' ? fmt(v) : v}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  )
}

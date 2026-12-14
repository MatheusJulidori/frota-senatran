import { useMemo, useState } from 'react'
import { useConsulta } from '../api'
import { BarList } from '../charts/BarList'
import { Card } from '../charts/Card'
import { ColumnChart } from '../charts/ColumnChart'
import { adicionar, type Filtros } from '../filtros'
import { fmt, fmtAnos, fmtPct } from '../format'
import { useSerieAno } from './PanoramaView'

type Props = { q: Record<string, unknown>; f: Filtros; setF: (f: Filtros) => void; anoRef: number }

/** Faixas de idade (anos desde a fabricação), da mais nova para a mais velha. */
const FAIXAS = [
  { id: 'ate5', rotulo: 'Até 5 anos', de: 0, ate: 5 },
  { id: '6a10', rotulo: '6 a 10 anos', de: 6, ate: 10 },
  { id: '11a20', rotulo: '11 a 20 anos', de: 11, ate: 20 },
  { id: 'mais20', rotulo: 'Mais de 20 anos', de: 21, ate: 999 },
]

export function IdadeView({ q, f, setF, anoRef }: Props) {
  const { res, serie } = useSerieAno(q)
  const [faixa, setFaixa] = useState<string | null>(null)
  const porMarca = useConsulta({ ...q, agrupar: ['marca'], medidas: ['idade_media'], limite: 15 })

  const faixas = useMemo(() => {
    const comAno = serie.todos.reduce((s, r) => s + r.total, 0)
    return FAIXAS.map((fx) => {
      const n = serie.todos.filter((r) => anoRef - r.ano >= fx.de && anoRef - r.ano <= fx.ate).reduce((s, r) => s + r.total, 0)
      return { ...fx, n, share: comAno ? n / comAno : 0 }
    })
  }, [serie.todos, anoRef])

  const ativa = FAIXAS.find((x) => x.id === faixa)
  const naFaixa = ativa ? (ano: number) => anoRef - ano >= ativa.de && anoRef - ano <= ativa.ate : undefined

  return (
    <div className="grid">
      <Card
        largo
        titulo="Quantos anos tem a frota"
        subtitulo="Parte de quem tem ano de fabricação informado. Escolha uma faixa para destacá-la no gráfico."
        carregando={res.loading}
        erro={res.error?.message}
      >
        <div className="segbar-wrap">
          <div className="segmented segmented-wide" role="radiogroup" aria-label="Faixa de idade em destaque">
            {faixas.map((fx) => (
              <button key={fx.id} type="button" role="radio" aria-checked={faixa === fx.id} onClick={() => setFaixa(faixa === fx.id ? null : fx.id)}>
                <span className="seg-label">{fx.rotulo}</span>
                <span className="seg-value">{fmtPct(fx.share)}</span>
                <span className="seg-note">{fmt(fx.n)}</span>
              </button>
            ))}
          </div>
          {ativa && (
            <button type="button" className="btn-text"
              onClick={() => setF({ ...f, ano_min: Math.max(1900, anoRef - Math.min(ativa.ate, 120)), ano_max: anoRef - ativa.de })}>
              Filtrar só “{ativa.rotulo.toLowerCase()}”
            </button>
          )}
        </div>
      </Card>

      <Card
        largo
        titulo="Veículos por ano de fabricação"
        subtitulo={serie.desde ? `Desde ${serie.desde}. O último ano é parcial.` : undefined}
        carregando={res.loading}
        erro={res.error?.message}
        tabela={{
          linhas: [...serie.pontos].reverse(),
          colunas: [{ titulo: 'Ano', valor: (p) => String(p.x) }, { titulo: 'Veículos', valor: (p) => p.y, numero: true }],
        }}
      >
        <ColumnChart pontos={serie.pontos} ariaLabel="Veículos por ano de fabricação" rotulo={(x) => `fabricados em ${x}`} destaque={naFaixa} />
      </Card>

      <Card
        largo
        titulo="Idade média por marca"
        subtitulo="As 15 marcas com mais veículos no recorte. Clique para filtrar."
        carregando={porMarca.loading}
        erro={porMarca.error?.message}
        tabela={{
          linhas: porMarca.data?.linhas ?? [],
          colunas: [
            { titulo: 'Marca', valor: (r) => r.marca ?? '' },
            { titulo: 'Idade média', valor: (r) => (r.idade_media != null ? fmtAnos(r.idade_media) : '—') },
            { titulo: 'Veículos', valor: (r) => r.total, numero: true },
          ],
        }}
      >
        <BarList
          ariaLabel="Idade média por marca"
          formatar={fmtAnos}
          items={(porMarca.data?.linhas ?? [])
            .filter((r) => r.idade_media != null)
            .map((r) => ({ key: r.marca!, label: r.marca!, value: r.idade_media!, hint: `${fmt(r.total)} veículos` }))}
          selected={f.marca}
          onSelect={(m) => setF(f.marca.includes(m) ? { ...f, marca: f.marca.filter((x) => x !== m) } : adicionar(f, 'marca', m))}
        />
      </Card>
    </div>
  )
}

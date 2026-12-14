import { useEffect, useMemo, useState } from 'react'
import { useIndicadores, useRpc, type Opcoes } from './api'
import { FilterBar } from './components/FilterBar'
import { Kpis } from './components/Kpis'
import { SearchBox } from './components/SearchBox'
import { Tabs } from './components/Tabs'
import { gravarUrl, lerUrl, paraApi, type Filtros, type Visao } from './filtros'
import { GeografiaView } from './views/GeografiaView'
import { IdadeView } from './views/IdadeView'
import { PanoramaView } from './views/PanoramaView'
import { TabelaView } from './views/TabelaView'

const ABAS = [
  { id: 'tabela', rotulo: 'Tabela' },
  { id: 'panorama', rotulo: 'Panorama' },
  { id: 'geografia', rotulo: 'Estados e cidades' },
  { id: 'idade', rotulo: 'Idade da frota' },
]

export function App() {
  const inicial = useMemo(lerUrl, [])
  const [f, setFiltros] = useState<Filtros>(inicial.f)
  const [v, setVisao] = useState<Visao>(inicial.v)
  useEffect(() => gravarUrl(f, v), [f, v])

  // Mudou o recorte: a tabela volta para a primeira página.
  const setF = (g: Filtros) => {
    setFiltros(g)
    setVisao((cur) => ({ ...cur, pagina: 0 }))
  }
  const setV = (p: Partial<Visao>) => setVisao((cur) => ({ ...cur, ...p }))

  const opcoes = useRpc<Opcoes>('opcoes', {})
  const q = useMemo(() => paraApi(f), [f])
  const ind = useIndicadores(q)
  const total = ind.data?.total ?? 0
  const competencia = opcoes.data?.competencia
  const anoRef = competencia ? Number(competencia.slice(0, 4)) : new Date().getFullYear()

  return (
    <>
      <a className="skip" href="#resultados">Pular para os resultados</a>
      <header className="topbar">
        <div className="topbar-inner">
          <p className="brand">Frota do Brasil</p>
          <p className="topbar-meta">
            Veículos registrados no RENAVAM, dados abertos da SENATRAN
            {competencia && <>, {formatarCompetencia(competencia)}</>}
          </p>
        </div>
      </header>

      <div className="page">
        <h1 className="sr-only">Frota de veículos registrados no Brasil</h1>
        <section className="query" aria-label="Filtros">
          <SearchBox f={f} setF={setF} opcoes={opcoes.data} />
          <FilterBar f={f} setF={setF} opcoes={opcoes.data} />
        </section>

        <Kpis ind={ind} />

        <Tabs abas={ABAS} ativa={v.aba} onChange={(aba) => setV({ aba })} />
        <main id="resultados" className="tabpanel" role="tabpanel" aria-labelledby={`tab-${v.aba}`} tabIndex={-1}>
          {v.aba === 'tabela' && <TabelaView q={q} f={f} setF={setF} v={v} setV={setV} />}
          {v.aba === 'panorama' && <PanoramaView q={q} f={f} setF={setF} total={total} />}
          {v.aba === 'geografia' && <GeografiaView q={q} f={f} setF={setF} total={total} opcoes={opcoes.data} />}
          {v.aba === 'idade' && <IdadeView q={q} f={f} setF={setF} anoRef={anoRef} />}
        </main>

        <footer className="page-foot">
          <p>
            Fonte: SENATRAN, frota por UF, município, marca/modelo e ano de fabricação. São veículos{' '}
            <strong>registrados</strong>, não necessariamente em circulação: quem foi sucateado sem dar baixa continua contando.
          </p>
          <p>
            O tipo (carro, moto, caminhão…) não existe no arquivo de modelos. Ele é inferido pela família do modelo e fica a
            cerca de 1% dos totais oficiais por tipo em Carros e Motos. “Modelo” é a família (Onix, Gol); “versão” é o
            nome completo do cadastro.
          </p>
        </footer>
      </div>
    </>
  )
}

function formatarCompetencia(iso: string) {
  const [a, m] = iso.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(a, m - 1, 1))
}

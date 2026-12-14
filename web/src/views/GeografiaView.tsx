import { useConsulta, type Opcoes } from '../api'
import { BarList } from '../charts/BarList'
import { Card } from '../charts/Card'
import { TileMap } from '../charts/TileMap'
import { adicionar, type Filtros } from '../filtros'
import { tituloCaso } from '../format'

type Props = { q: Record<string, unknown>; f: Filtros; setF: (f: Filtros) => void; total: number; opcoes?: Opcoes }

export function GeografiaView({ q, f, setF, total, opcoes }: Props) {
  const ufs = useConsulta({ ...q, agrupar: ['uf'], limite: 30 })
  const municipios = useConsulta({ ...q, agrupar: ['municipio'], limite: 20 })
  const nomeUf = (s: string) => tituloCaso(opcoes?.ufs.find((u) => u.sigla === s)?.nome ?? s)
  // Registros sem UF na fonte (uf NULL) não têm bloco no mapa; ficam no total do recorte.
  const dadosUf = (ufs.data?.linhas ?? []).filter((r) => r.uf).map((r) => ({ uf: r.uf!, nome: nomeUf(r.uf!), total: r.total }))
  const alternaUf = (uf: string) => setF(f.uf.includes(uf) ? { ...f, uf: f.uf.filter((x) => x !== uf) } : adicionar(f, 'uf', uf))

  const ondeMunicipios = f.uf.length === 1 ? ` em ${nomeUf(f.uf[0])}` : f.uf.length > 1 ? ' nos estados escolhidos' : ' do país'

  return (
    <div className="grid">
      <Card
        titulo="Por estado"
        subtitulo="Cor em 5 faixas de igual número de estados. Clique para filtrar."
        carregando={ufs.loading}
        erro={ufs.error?.message}
        tabela={{
          linhas: dadosUf,
          colunas: [
            { titulo: 'UF', valor: (r) => r.uf },
            { titulo: 'Estado', valor: (r) => r.nome },
            { titulo: 'Veículos', valor: (r) => r.total, numero: true },
          ],
        }}
      >
        <TileMap dados={dadosUf} total={total} selecionadas={f.uf} onSelect={alternaUf} />
      </Card>

      <Card
        titulo={`Municípios com mais veículos${ondeMunicipios}`}
        subtitulo="Os 20 maiores do recorte. Clique para filtrar."
        carregando={municipios.loading}
        erro={municipios.error?.hint === 'refinar' ? undefined : municipios.error?.message}
        tabela={{
          linhas: municipios.data?.linhas ?? [],
          colunas: [
            { titulo: 'Município', valor: (r) => tituloCaso(r.municipio ?? '') },
            { titulo: 'UF', valor: (r) => r.uf ?? '' },
            { titulo: 'Veículos', valor: (r) => r.total, numero: true },
          ],
        }}
      >
        {municipios.error?.hint === 'refinar' ? (
          <div className="state">
            <p className="state-title">Escolha uma marca, um modelo ou uma cidade</p>
            <p>{municipios.error.message}</p>
          </div>
        ) : (
          <BarList
            ariaLabel="Municípios por número de veículos"
            items={(municipios.data?.linhas ?? []).map((r) => ({
              key: `${r.uf}|${r.municipio}`, label: `${tituloCaso(r.municipio)} (${r.uf ?? 'sem UF'})`, value: r.total,
            }))}
            selected={f.municipio}
            total={total}
            onSelect={(k) => setF(f.municipio.includes(k) ? { ...f, municipio: f.municipio.filter((x) => x !== k) } : adicionar(f, 'municipio', k))}
          />
        )}
      </Card>
    </div>
  )
}

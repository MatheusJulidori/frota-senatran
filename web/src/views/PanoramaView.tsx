import { useMemo } from 'react'
import { useConsulta, type Linha } from '../api'
import { BarList } from '../charts/BarList'
import { Card } from '../charts/Card'
import { LineChart } from '../charts/LineChart'
import { adicionar, type Filtros } from '../filtros'
import { fmt, GRUPOS, TIPOS } from '../format'

/** Série por ano sem o rabo de anos com 1 ou 2 registros (erros de cadastro) que achata o gráfico. */
export function useSerieAno(q: Record<string, unknown>) {
  const res = useConsulta({ ...q, agrupar: ['ano'], ordem: 'ano', limite: 200 })
  const serie = useMemo(() => {
    const rows = (res.data?.linhas ?? []).filter((r): r is Linha & { ano: number } => r.ano != null)
    const semAno = (res.data?.linhas ?? []).find((r) => r.ano == null)?.total ?? 0
    const pico = Math.max(0, ...rows.map((r) => r.total))
    const ini = rows.findIndex((r) => r.total >= pico * 0.002)
    const visiveis = ini < 0 ? rows : rows.slice(ini)
    const omitidos = (ini < 0 ? [] : rows.slice(0, ini)).reduce((s, r) => s + r.total, 0)
    return { pontos: visiveis.map((r) => ({ x: r.ano, y: r.total })), omitidos, semAno, desde: visiveis[0]?.ano, todos: rows }
  }, [res.data])
  return { res, serie }
}

type Props = { q: Record<string, unknown>; f: Filtros; setF: (f: Filtros) => void; total: number }

export function PanoramaView({ q, f, setF, total }: Props) {
  const { res: serieRes, serie } = useSerieAno(q)
  const marcas = useConsulta({ ...q, agrupar: ['marca'], limite: 12 })
  const familias = useConsulta({ ...q, agrupar: ['familia'], limite: 12 })
  const tipos = useConsulta({ ...q, agrupar: ['tipo', 'grupo'], limite: 30 })

  const nota = [
    serie.desde && serie.omitidos > 0 ? `Desde ${serie.desde}; ${fmt(serie.omitidos)} veículos de anos anteriores ficam de fora.` : null,
    serie.semAno > 0 ? `${fmt(serie.semAno)} sem ano informado.` : null,
    'O último ano é parcial.',
  ].filter(Boolean).join(' ')

  return (
    <div className="grid">
      <Card
        largo
        titulo="Por ano de fabricação"
        subtitulo={nota}
        carregando={serieRes.loading}
        erro={serieRes.error?.message}
        tabela={{
          linhas: [...serie.pontos].reverse(),
          colunas: [{ titulo: 'Ano', valor: (p) => String(p.x) }, { titulo: 'Veículos', valor: (p) => p.y, numero: true }],
        }}
      >
        <LineChart points={serie.pontos} ariaLabel="Veículos por ano de fabricação" />
      </Card>

      <Card
        titulo="Marcas"
        subtitulo="As 12 maiores do recorte. Clique para filtrar."
        carregando={marcas.loading}
        erro={marcas.error?.message}
        tabela={{ linhas: marcas.data?.linhas ?? [], colunas: [{ titulo: 'Marca', valor: (r) => r.marca ?? '' }, { titulo: 'Veículos', valor: (r) => r.total, numero: true }] }}
      >
        <BarList
          ariaLabel="Marcas por número de veículos"
          items={(marcas.data?.linhas ?? []).map((r) => ({ key: r.marca!, label: r.marca!, value: r.total }))}
          selected={f.marca}
          total={total}
          onSelect={(m) => setF(f.marca.includes(m) ? { ...f, marca: f.marca.filter((x) => x !== m) } : adicionar(f, 'marca', m))}
        />
      </Card>

      <Card
        titulo="Modelos"
        subtitulo="Famílias de modelo (todas as versões). Clique para filtrar."
        carregando={familias.loading}
        erro={familias.error?.message}
        tabela={{
          linhas: familias.data?.linhas ?? [],
          colunas: [
            { titulo: 'Modelo', valor: (r) => r.familia || '(sem modelo)' },
            { titulo: 'Marca', valor: (r) => r.marca ?? '' },
            { titulo: 'Veículos', valor: (r) => r.total, numero: true },
          ],
        }}
      >
        <BarList
          ariaLabel="Modelos por número de veículos"
          items={(familias.data?.linhas ?? []).filter((r) => r.familia).map((r) => ({
            key: `${r.marca}|${r.familia}`, label: r.familia!, value: r.total, hint: r.marca,
          }))}
          selected={f.familia}
          total={total}
          onSelect={(k) => setF(f.familia.includes(k) ? { ...f, familia: f.familia.filter((x) => x !== k) } : adicionar(f, 'familia', k))}
        />
      </Card>

      <Card
        largo
        titulo="Por tipo de veículo"
        subtitulo="Tipo inferido pelo modelo; a divisão dentro de Carros (automóvel, camioneta, utilitário) é aproximada."
        carregando={tipos.loading}
        erro={tipos.error?.message}
        tabela={{
          linhas: tipos.data?.linhas ?? [],
          colunas: [{ titulo: 'Tipo', valor: (r) => TIPOS[r.tipo ?? ''] ?? r.tipo ?? '' }, { titulo: 'Veículos', valor: (r) => r.total, numero: true }],
        }}
      >
        <BarList
          ariaLabel="Veículos por tipo"
          items={(tipos.data?.linhas ?? []).map((r) => ({ key: r.tipo!, label: TIPOS[r.tipo!] ?? r.tipo!, value: r.total, hint: GRUPOS[r.grupo!] }))}
          selected={f.tipo}
          total={total}
          onSelect={(t) => setF(f.tipo.includes(t) ? { ...f, tipo: f.tipo.filter((x) => x !== t) } : adicionar(f, 'tipo', t))}
        />
      </Card>
    </div>
  )
}


import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useDebounced, useRpc, type Opcoes, type Sugestao } from '../api'
import { adicionar, normalizar, type Filtros } from '../filtros'
import { fmtCurto, GRUPOS, TIPOS, tituloCaso } from '../format'

type Opcao = {
  id: string
  termo: number
  rotuloTermo?: string
  grupo: string
  texto: string
  detalhe?: string
  aplicar: (f: Filtros) => Filtros
}

/** Até 4 termos de 2+ caracteres (ou um ano), normalizados como os nomes da fonte. */
const termosDe = (s: string) =>
  s.split(',').map(normalizar).filter((x) => x.length >= 2).slice(0, 4)

const GRUPO_ORDEM = ['Ano', 'Tipo', 'Estado', 'Marca', 'Modelo', 'Município', 'Versão', 'Origem']
const CAMPO_GRUPO: Record<string, string> = { marca: 'Marca', familia: 'Modelo', modelo: 'Versão', municipio: 'Município' }

/**
 * Caixa "pergunte": um só campo para marca, modelo, versão, município, estado, tipo, ano e origem.
 * Cada escolha vira um filtro (chip). Padrão ARIA combobox + listbox, todo operável pelo teclado.
 */
export function SearchBox({ f, setF, opcoes }: { f: Filtros; setF: (f: Filtros) => void; opcoes?: Opcoes }) {
  const [texto, setTexto] = useState('')
  const [aberto, setAberto] = useState(false)
  const [ativo, setAtivo] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const busca = useDebounced(termosDe(texto).join(','))
  const remoto = useRpc<Sugestao[]>('sugestoes', { busca, limite: 5 }, busca.length >= 2)

  // Termos separados por vírgula: "onix, campinas, 2020" vira três buscas; cada escolha consome o seu termo.
  const termos = useMemo(() => termosDe(texto), [texto])

  const itens = useMemo<Opcao[]>(() => {
    const out: Opcao[] = []
    termos.forEach((b, t) => {
      const doTermo = (o: Omit<Opcao, 'termo' | 'rotuloTermo'>) => out.push({ ...o, termo: t, rotuloTermo: termos.length > 1 ? b : undefined })

      // Ano: "2020" oferece o ano exato e os dois intervalos abertos.
      const ano = b.match(/\b(19\d\d|20\d\d)\b/)?.[1]
      if (ano) {
        const n = Number(ano)
        doTermo({ id: `${t}:ano=${n}`, grupo: 'Ano', texto: `Fabricados em ${n}`, aplicar: (g) => ({ ...g, ano_min: n, ano_max: n }) })
        doTermo({ id: `${t}:ano>=${n}`, grupo: 'Ano', texto: `De ${n} em diante`, aplicar: (g) => ({ ...g, ano_min: n, ano_max: undefined }) })
        doTermo({ id: `${t}:ano<=${n}`, grupo: 'Ano', texto: `Até ${n}`, aplicar: (g) => ({ ...g, ano_min: undefined, ano_max: n }) })
      }

      // Tipo e subtipo, pelo rótulo em português ("moto", "caminhão", "ônibus").
      for (const [k, rot] of Object.entries(GRUPOS))
        if (k !== 'NAO_CLASSIFICADO' && normalizar(rot).includes(b))
          doTermo({ id: `${t}:grupo=${k}`, grupo: 'Tipo', texto: rot, aplicar: (g) => adicionar(g, 'grupo', k) })
      for (const tp of opcoes?.tipos ?? []) {
        const rot = TIPOS[tp.tipo] ?? tp.tipo
        if (tp.tipo !== 'NAO_CLASSIFICADO' && normalizar(rot).includes(b) && !normalizar(GRUPOS[tp.grupo] ?? '').includes(b))
          doTermo({ id: `${t}:tipo=${tp.tipo}`, grupo: 'Tipo', texto: rot, detalhe: GRUPOS[tp.grupo], aplicar: (g) => adicionar(g, 'tipo', tp.tipo) })
      }

      // Estado: sigla exata ou parte do nome.
      for (const u of opcoes?.ufs ?? [])
        if (u.sigla === b || normalizar(u.nome).includes(b))
          doTermo({ id: `${t}:uf=${u.sigla}`, grupo: 'Estado', texto: tituloCaso(u.nome), detalhe: u.sigla, aplicar: (g) => adicionar(g, 'uf', u.sigla) })

      if ('IMPORTADOS'.startsWith(b)) doTermo({ id: `${t}:imp`, grupo: 'Origem', texto: 'Importados', aplicar: (g) => ({ ...g, importado: true }) })
      if ('NACIONAIS'.startsWith(b)) doTermo({ id: `${t}:nac`, grupo: 'Origem', texto: 'Nacionais', aplicar: (g) => ({ ...g, importado: false }) })

      // Do servidor: marcas, modelos (famílias), versões e municípios deste termo, maiores primeiro.
      if (busca === termos.join(','))
        for (const s of (remoto.data ?? []).filter((x) => x.termo === t)) {
          const grupo = CAMPO_GRUPO[s.campo]
          if (!grupo) continue
          // Contexto: a marca de um modelo/versão, a UF de um município.
          const detalhe = [s.contexto, `${fmtCurto(s.total)} veículos`].filter(Boolean).join(', ')
          const campo = s.campo as 'marca' | 'familia' | 'modelo' | 'municipio'
          doTermo({
            id: `${t}:${s.campo}=${s.chave}`, grupo, texto: s.campo === 'municipio' ? tituloCaso(s.rotulo) : s.rotulo, detalhe,
            aplicar: (g) => adicionar(g, campo, s.chave),
          })
        }
    })
    // Dentro de cada termo, o grupo com o melhor acerto vem primeiro (exato > começa com > contém):
    // "onix" abre em Modelo ONIX, não em Marca CHAMONIX.
    const nota = (o: Opcao) => {
      const b = termos[o.termo], t = normalizar(o.texto)
      return o.grupo === 'Ano' || t === b ? 3 : t.startsWith(b) ? 2 : 1
    }
    const melhor = new Map<string, number>()
    for (const o of out) melhor.set(`${o.termo}:${o.grupo}`, Math.max(melhor.get(`${o.termo}:${o.grupo}`) ?? 0, nota(o)))
    const ordem = (o: Opcao) => [o.termo, -(melhor.get(`${o.termo}:${o.grupo}`) ?? 0), GRUPO_ORDEM.indexOf(o.grupo)]
    return out
      .map((o, i) => ({ o, i, k: ordem(o) }))
      .sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1] || x.k[2] - y.k[2] || x.i - y.i)
      .map((x) => x.o)
  }, [termos, busca, remoto.data, opcoes])

  const escolher = (o: Opcao) => {
    setF(o.aplicar(f))
    // Tira só o termo atendido; os outros continuam na caixa para a próxima escolha.
    setTexto(texto.split(',').map((x) => x.trim()).filter((x) => x.length > 0 && normalizar(x) !== termos[o.termo]).join(', '))
    setAtivo(0)
    input.current?.focus()
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setAberto(true)
      if (itens.length) setAtivo((i) => (i + (e.key === 'ArrowDown' ? 1 : itens.length - 1)) % itens.length)
    } else if (e.key === 'Enter' && aberto && itens[ativo]) {
      e.preventDefault()
      escolher(itens[ativo])
    } else if (e.key === 'Escape') {
      if (texto) setTexto('')
      else setAberto(false)
    }
  }

  const mostrar = aberto && texto.trim().length > 0
  const buscando = remoto.loading && busca.length >= 2
  let ultimoGrupo = ''

  return (
    <div className="ask">
      <label htmlFor={`${listId}-in`} className="ask-label">
        Pergunte à frota
      </label>
      <div className="ask-field">
        <svg className="ask-icon" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" />
          <path d="m13 13 4 4" />
        </svg>
        <input
          ref={input}
          id={`${listId}-in`}
          type="search"
          role="combobox"
          aria-expanded={mostrar}
          aria-controls={`${listId}-list`}
          aria-autocomplete="list"
          aria-activedescendant={mostrar && itens[ativo] ? `${listId}-${ativo}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Marca, modelo, versão, cidade, estado, ano ou tipo… ex.: Onix, Campinas, 2020"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value)
            setAtivo(0)
            setAberto(true)
          }}
          onFocus={() => setAberto(true)}
          onBlur={() => setAberto(false)}
          onKeyDown={onKey}
        />
      </div>
      {mostrar && (
        <ul id={`${listId}-list`} role="listbox" className="ask-list" aria-label="Sugestões" aria-busy={buscando}>
          {itens.length === 0 && (
            <li className="ask-empty" role="presentation">
              {buscando ? 'Buscando…' : termos.length === 0 ? 'Digite ao menos 2 letras.' : 'Nada encontrado. Tente só o nome do modelo, da marca ou da cidade.'}
            </li>
          )}
          {itens.map((o, i) => {
            const chaveGrupo = `${o.termo}:${o.grupo}`
            const cabecalho = chaveGrupo !== ultimoGrupo ? (o.rotuloTermo ? `${o.grupo} para “${o.rotuloTermo.toLowerCase()}”` : o.grupo) : null
            ultimoGrupo = chaveGrupo
            return [
              cabecalho && (
                <li key={`h-${chaveGrupo}`} role="presentation" className="ask-group">
                  {cabecalho}
                </li>
              ),
              <li
                key={o.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === ativo}
                className="ask-option"
                // mousedown, não click: o click viria depois do blur que fecha a lista.
                onMouseDown={(e) => {
                  e.preventDefault()
                  escolher(o)
                }}
                onMouseEnter={() => setAtivo(i)}
              >
                <span className="ask-option-text">{o.texto}</span>
                {o.detalhe && <span className="ask-option-detail">{o.detalhe}</span>}
              </li>,
            ]
          })}
        </ul>
      )}
    </div>
  )
}

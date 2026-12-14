# Frota do Brasil

Consulte a frota de veículos registrados no Brasil (RENAVAM/SENATRAN) por marca, modelo, ano, estado e município:
136 milhões de veículos, 5.570 municípios, competência de outubro de 2026.

O projeto carrega o arquivo mensal da SENATRAN num Postgres, expõe uma API somente-leitura com PostgREST e
traz um site para "perguntar" à frota: filtros livres, indicadores, tabela agrupável, gráficos e mapa.

![Tabela com filtro de carros, indicadores e agrupamento por marca e modelo](docs/tabela.webp)

## O que dá para fazer

- **Perguntar em texto livre.** A busca aceita vários termos separados por vírgula (`onix, campinas, 2020`)
  e sugere marca, modelo, versão, município, estado, tipo ou ano para cada um.
- **Ver indicadores do recorte.** Total de veículos e participação na frota do país, marcas, modelos,
  municípios, idade média, % de importados e modelo mais comum.
- **Montar a própria tabela.** Agrupe por até 4 campos (marca, modelo, versão, ano, estado, município, tipo,
  subtipo, origem), ordene, pagine, filtre a partir de uma linha e exporte CSV.
- **Explorar em gráficos.** Veículos por ano de fabricação, maiores marcas e modelos, tipos de veículo,
  mapa por estado, maiores municípios e faixas de idade da frota.
- **Compartilhar.** Filtros, aba e agrupamento ficam na URL.

| Panorama | Estados e cidades |
|---|---|
| ![Panorama de motos: série por ano, marcas e modelos](docs/panorama.webp) | ![Mapa por estado e maiores municípios](docs/estados.webp) |

## Como funciona

```
TXT SENATRAN ─► import_frota.sql ─► Postgres ─► tipos_veiculo.sql (tipo do veículo e views agregadas)
                                       └─ schema api (api.sql) ─► PostgREST ─► web/ (Vite + React)
```

- **Uma partição por mês.** A tabela `frota` é particionada por competência; o TXT entra por `COPY` direto no servidor.
- **Tipo inferido.** O arquivo de modelos não traz o tipo (carro, moto, caminhão…). Ele é inferido pela família
  do modelo com regras editáveis em `regra_tipo`, e fica a cerca de 1% dos totais oficiais em carros e motos.
- **Views agregadas.** A API escolhe a menor view materializada que responde à pergunta (de 6 MB a 144 MB),
  e só vai à tabela bruta (4,7 GB) com um filtro seletivo. A maioria das respostas sai em milissegundos.
- **Só funções na API.** O PostgREST expõe apenas o schema `api`, com funções somente-leitura, tempo-limite
  de 3 s por consulta e valores sempre como parâmetros. Tabelas e views não são acessíveis.
- **Site sem biblioteca de gráficos.** React com SVG desenhado à mão, acessível por teclado e leitor de tela,
  modo claro e escuro.

## Rodar do zero

Precisa de Docker, Node 22+, pnpm e zstd. A carga usa uns 15 GB de disco no volume do Postgres e leva alguns minutos.

**1. Remontar o TXT.** O arquivo da SENATRAN tem 1,2 GB; aqui ele está comprimido com zstd e dividido em partes
menores que o limite do GitHub. Fonte original, para baixar este ou meses mais novos:
[RENAVAM no portal de dados abertos do Ministério dos Transportes](https://dados.transportes.gov.br/dataset/registro-nacional-de-veiculos-automotores-renavam/resource/453f37c0-f01a-4193-b7ac-7b0c38901be7).

```bash
cat data/I_Frota_*.TXT.zst.part* | zstd -d --long=27 -o data/I_Frota_por_UF_Municipio_Marca_e_Modelo_Ano_Outubro_2026.TXT
cd data && sha256sum -c SHA256SUMS && cd ..
```

**2. Senhas.** `cp deploy/.env.example deploy/.env` e troque as duas senhas.

**3. Postgres.** A porta fica só no `127.0.0.1`. Os `-c` são para uma máquina com 16 GB+ de RAM; em máquina menor, tire-os.

```bash
set -a; . deploy/.env; set +a
docker network create frota-net
docker run -d --name frota-postgres --network frota-net --shm-size=2g \
  -e POSTGRES_USER=frota -e POSTGRES_DB=frota -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
  -p 127.0.0.1:5440:5432 -v frota_pgdata:/var/lib/postgresql -v "$PWD/data":/import:ro \
  postgres:18 -c shared_buffers=4GB -c maintenance_work_mem=4GB -c work_mem=256MB -c max_wal_size=16GB
```

**4. Carga, classificação e API**, nesta ordem:

```bash
docker exec -i frota-postgres psql -U frota -d frota \
  -v arquivo=/import/I_Frota_por_UF_Municipio_Marca_e_Modelo_Ano_Outubro_2026.TXT -v competencia=2026-10-01 < import_frota.sql
docker exec -i frota-postgres psql -U frota -d frota < tipos_veiculo.sql
docker exec -i frota-postgres psql -U frota -d frota -v senha_authenticator="'$AUTHENTICATOR_PASSWORD'" < api.sql
```

**5. PostgREST e site.**

```bash
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d   # API em http://127.0.0.1:3000
cd web && pnpm install && pnpm dev                                          # site em http://127.0.0.1:5173
```

Nos dias seguintes basta `docker start frota-postgres frota-postgrest` e `pnpm dev`.
Teste rápido da API: `curl -G http://127.0.0.1:3000/rpc/indicadores --data-urlencode 'q={}'`.

### Mês novo

1. Baixe o TXT novo no link acima e coloque em `data/` (montada em `/import`).
2. Rode o `import_frota.sql` com o arquivo e a competência do mês:
   ```bash
   docker exec -i frota-postgres psql -U frota -d frota -v arquivo=/import/<arquivo>.TXT -v competencia=AAAA-MM-01 < import_frota.sql
   ```
   Ele já reclassifica e atualiza as views; a API passa a servir a competência mais recente.

## API

`GET /rpc/<nome>?param=valor`; todos os parâmetros são opcionais, salvo os em negrito. Documentação OpenAPI em `GET /`.

| Endpoint | Parâmetros | Retorna |
|---|---|---|
| `consulta` | **q** (JSON, abaixo) | `{fonte, competencia, grupos, soma, linhas}` |
| `indicadores` | **q** (JSON, só filtros) | total, marcas, famílias, modelos, líder, municípios, idade média, % importado, total do Brasil |
| `sugestoes` | busca (até 4 termos separados por vírgula), apenas, limite | termo, campo, chave, rótulo, contexto, total |
| `opcoes` | – | competência, grupos, tipos, UFs, faixa de anos |
| `resumo` | grupo, uf, marca, familia | total, nº de marcas e modelos |
| `marcas` | grupo, uf, limite (≤100) | marca, total |
| `familias` | grupo, uf, marca, limite (≤100) | marca, família, tipo, total |
| `serie_ano` | grupo, uf, marca, familia | ano, total |
| `ufs` | grupo, marca, familia | UF, total |
| `municipios` | **uf**, grupo, marca, limite (≤200) | município, total |

`grupo`: CARRO, MOTO, PESADO, IMPLEMENTO, OUTROS.

O `q` de `consulta` e `indicadores` aceita:

- listas `grupo`, `tipo`, `uf`, `municipio` (`UF|NOME`), `marca`, `familia` (`MARCA|FAMILIA`) e
  `modelo` (`MARCA|FAMILIA|MODELO`), até 50 valores cada;
- `ano_min`, `ano_max`, `importado`;
- `agrupar`: até 4 de marca, familia, modelo, ano, uf, municipio, grupo, tipo, importado;
- `medidas`: `idade_media`, `pct_importado`;
- `ordem` (`-total`, `ano`…), `limite` (≤500), `pagina`.

Exemplo: os modelos de carro mais comuns em Campinas.

```bash
curl -G http://127.0.0.1:3000/rpc/consulta \
  --data-urlencode 'q={"grupo":["CARRO"],"municipio":["SP|CAMPINAS"],"agrupar":["marca","familia"],"limite":10}'
```

Cruzar município com modelo, ano ou origem só é possível na tabela bruta, então exige um filtro seletivo
(município, marca, família, modelo ou até 6 anos). Sem ele, a resposta é 400 com hint `refinar`.

## Sobre os dados

- São veículos **registrados**, não necessariamente em circulação: quem foi sucateado sem dar baixa continua contando.
- "Modelo" é a família (Onix, Gol); "versão" é o nome completo do cadastro (ONIX 1.0MT LT).
- Cerca de 680 mil veículos vêm sem estado na fonte ("Sem Informação"); entram nos totais, mas não no mapa.
- Nomes de municípios vêm sem acento da fonte.
- Fonte: [SENATRAN, dados abertos do RENAVAM](https://dados.transportes.gov.br/dataset/registro-nacional-de-veiculos-automotores-renavam).

## Estrutura

| Caminho | O que é |
|---|---|
| `import_frota.sql` | Carga do TXT mensal (COPY), uma partição por competência |
| `tipos_veiculo.sql` | Regras de tipo (carro, moto…), `vw_frota` e views agregadas `mv_*` |
| `api.sql` | Schema `api` exposto pelo PostgREST: só funções somente-leitura |
| `deploy/` | `docker-compose.yml` do PostgREST e `.env.example` (copie para `.env`, que fica fora do git) |
| `data/` | TXT de outubro/2026 comprimido em partes e `SHA256SUMS` do original |
| `web/` | Site (Vite, React, TypeScript) |
| `docs/` | Imagens deste README |
| `xlsx_tipo_para_csv.py`, `inspect_xlsx.py`, `top_familias.txt` | Apoio para validar a classificação de tipos com a planilha oficial |

## Licença

Código sob [licença MIT](LICENSE). Os dados em `data/` são da SENATRAN, publicados como dados abertos no
portal do Ministério dos Transportes, e seguem os termos de lá.

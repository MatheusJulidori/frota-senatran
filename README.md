# Frota SENATRAN

Frota de veículos registrados no Brasil (RENAVAM), consultável por SQL, API e site.

```
TXT SENATRAN ─► import_frota.sql ─► Postgres (frota-postgres :5440)
                tipos_veiculo.sql      └─ schema api (api.sql) ─► PostgREST (:3000) ─► web/ (Vite + React)
```

## Arquivos

| Arquivo | O que faz |
|---|---|
| `import_frota.sql` | Carrega o TXT mensal (COPY), uma partição por competência |
| `tipos_veiculo.sql` | Regras de tipo (carro, moto…), `vw_frota` e views agregadas `mv_*` |
| `xlsx_tipo_para_csv.py` | Converte a planilha oficial por tipo (usada para validar a classificação) |
| `api.sql` | Schema `api` exposto pelo PostgREST: só funções somente-leitura |
| `deploy/` | `docker-compose.yml` do PostgREST; `.env.example` (copie para `.env`, que fica fora do git) |
| `data/` | TXT de outubro/2026 comprimido em partes e `SHA256SUMS` do original |
| `web/` | Site estático |

## Rodar do zero

Precisa de Docker, Node 22+ e pnpm. A carga usa uns 15 GB de disco no volume do Postgres e leva alguns minutos.

**1. Remontar o TXT.** O arquivo da SENATRAN tem 1,2 GB; no repositório ele está comprimido com zstd e dividido em partes de 45 MB.
Fonte original, para baixar este ou meses mais novos: [RENAVAM no portal de dados abertos do Ministério dos Transportes](https://dados.transportes.gov.br/dataset/registro-nacional-de-veiculos-automotores-renavam/resource/453f37c0-f01a-4193-b7ac-7b0c38901be7).

```bash
cat data/I_Frota_*.TXT.zst.part* | zstd -d --long=27 -o data/I_Frota_por_UF_Municipio_Marca_e_Modelo_Ano_Outubro_2026.TXT
cd data && sha256sum -c SHA256SUMS && cd ..
```

**2. Senhas.** `cp deploy/.env.example deploy/.env` e troque as duas senhas.

**3. Postgres.** Porta só no `127.0.0.1`. Os `-c` são para uma máquina com 16 GB+ de RAM; em máquina menor, tire-os.

```bash
set -a; . deploy/.env; set +a
docker network create frota-net
docker run -d --name frota-postgres --network frota-net --shm-size=2g \
  -e POSTGRES_USER=frota -e POSTGRES_DB=frota -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
  -p 127.0.0.1:5440:5432 -v frota_pgdata:/var/lib/postgresql -v "$PWD/data":/import:ro \
  postgres:18 -c shared_buffers=4GB -c maintenance_work_mem=4GB -c work_mem=256MB -c max_wal_size=16GB
```

**4. Carga, classificação e API** (nesta ordem):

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

Dias seguintes: `docker start frota-postgres frota-postgrest` e `pnpm dev`.

Teste rápido da API: `curl 'http://127.0.0.1:3000/rpc/indicadores?q={}'`.

## Endpoints (`GET /rpc/<nome>?param=valor`, parâmetros opcionais)

| Endpoint | Parâmetros | Retorna |
|---|---|---|
| `consulta` | **q** (JSON, abaixo) | `{fonte, competencia, grupos, soma, linhas}` |
| `indicadores` | **q** (JSON, só filtros) | total, marcas, famílias, modelos, líder, municípios, idade média, % importado, total do Brasil |
| `sugestoes` | busca (termos separados por vírgula, até 4), apenas, limite | termo, campo, chave, rótulo, contexto, total |
| `opcoes` | – | competência, grupos, tipos, UFs, faixa de anos |
| `resumo` | grupo, uf, marca, familia | total, nº de marcas e modelos |
| `marcas` | grupo, uf, limite (≤100) | marca, total |
| `familias` | grupo, uf, marca, limite (≤100) | marca, família, tipo, total |
| `serie_ano` | grupo, uf, marca, familia | ano, total |
| `ufs` | grupo, marca, familia | UF, total |
| `municipios` | **uf**, grupo, marca, limite (≤200) | município, total |

`grupo`: CARRO, MOTO, PESADO, IMPLEMENTO, OUTROS. Documentação OpenAPI em `GET /`.

`q` de `consulta`/`indicadores`, todos opcionais: listas `grupo`, `tipo`, `uf`, `municipio` (`UF|NOME`), `marca`,
`familia` (`MARCA|FAMILIA`), `modelo` (`MARCA|FAMILIA|MODELO`), até 50 valores cada; `ano_min`, `ano_max`, `importado`;
`agrupar` (até 4 de marca, familia, modelo, ano, uf, municipio, grupo, tipo, importado); `medidas` (`idade_media`,
`pct_importado`); `ordem` (`-total`, `ano`…); `limite` (≤500); `pagina`.

A função escolhe a menor view agregada que cobre filtros e agrupamento (`mv_frota_modelo`, `mv_frota_uf_familia_ano`,
`mv_frota_municipio_marca`, `mv_frota_uf_modelo_ano`). Município cruzado com modelo, ano ou origem só sai da tabela
bruta e exige um filtro seletivo (município, marca, família, modelo ou até 6 anos); sem isso a resposta é 400 com
hint `refinar`. A busca usa `mv_busca` (trigram). Tabelas e views não são expostas: só as funções do schema `api`.

## Mês novo

1. Colocar o TXT novo em `data/` (montada em `/import`).
2. `docker exec -i frota-postgres psql -U frota -d frota -v arquivo=/import/<arquivo>.TXT -v competencia=AAAA-MM-01 < import_frota.sql`
   (já reclassifica e atualiza as views; a API passa a servir a competência mais recente).

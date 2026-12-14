-- API pública (PostgREST) da frota SENATRAN.
--
-- Modelo de segurança:
--   * PostgREST conecta como `authenticator` (só LOGIN, sem permissões próprias) e troca para `web_anon`.
--   * `web_anon` só tem USAGE no schema `api` e EXECUTE nas funções dele. Nenhuma tabela é legível diretamente.
--   * As funções são SECURITY DEFINER (rodam como o dono) com search_path fixo, e cada uma limita o nº de linhas.
--   * statement_timeout de 3s no web_anon corta qualquer consulta que fuja do previsto.
--
-- Uso: docker exec -i frota-postgres psql -U frota -d frota -v senha_authenticator="'...'" < api.sql
--      (a senha vem de deploy/.env; nunca fica neste arquivo)
--
-- Parâmetros NULL = "todos". Competência NULL = a mais recente.

\set ON_ERROR_STOP on

-- ---------------------------------------------------------------- papéis
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'web_anon') THEN
    CREATE ROLE web_anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticator') THEN
    CREATE ROLE authenticator LOGIN NOINHERIT;
  END IF;
END $$;
ALTER ROLE authenticator PASSWORD :senha_authenticator;
GRANT web_anon TO authenticator;
ALTER ROLE web_anon SET statement_timeout = '3s';

-- Higiene: nada do schema public é executável/legível por quem não é dono.
REVOKE ALL ON SCHEMA public FROM web_anon;
REVOKE EXECUTE ON PROCEDURE reclassificar() FROM PUBLIC;

DROP SCHEMA IF EXISTS api CASCADE;
CREATE SCHEMA api;
GRANT USAGE ON SCHEMA api TO web_anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA api REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ---------------------------------------------------------------- funções
-- Corpo em string (não BEGIN ATOMIC) de propósito: assim as views mv_* podem ser recriadas sem derrubar a API.

-- Auxiliar fora do schema api (não vira endpoint).
CREATE OR REPLACE FUNCTION public.frota_competencia(c date) RETURNS date
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(c, (SELECT max(competencia) FROM mv_frota_modelo))
$$;

-- Opções dos filtros + metadados.
CREATE FUNCTION api.opcoes(competencia date DEFAULT NULL) RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH c AS (SELECT frota_competencia(opcoes.competencia) AS v)
  SELECT json_build_object(
    'competencia', (SELECT v FROM c),
    'competencias', (SELECT json_agg(DISTINCT m.competencia ORDER BY m.competencia DESC) FROM mv_frota_modelo m),
    'grupos', (SELECT json_agg(g ORDER BY g.total DESC) FROM (
                 SELECT m.grupo, sum(m.total)::bigint AS total FROM mv_frota_modelo m, c
                 WHERE m.competencia = c.v AND m.grupo <> 'NAO_CLASSIFICADO' GROUP BY 1) g),
    'ufs', (SELECT json_agg(json_build_object('sigla', u.sigla, 'nome', u.nome, 'regiao', u.regiao) ORDER BY u.sigla) FROM uf u),
    'tipos', (SELECT json_agg(t ORDER BY t.total DESC) FROM (
                 SELECT m.grupo, m.tipo, sum(m.total)::bigint AS total FROM mv_frota_modelo m, c
                 WHERE m.competencia = c.v GROUP BY 1, 2) t),
    -- Anos com ao menos 100 veículos: abaixo disso é quase só erro de cadastro (ano 1900 etc.).
    'anos', (SELECT json_build_object('min', min(a.ano_fabricacao), 'max', max(a.ano_fabricacao)) FROM (
                 SELECT f.ano_fabricacao FROM mv_frota_uf_familia_ano f, c
                 WHERE f.competencia = c.v AND f.ano_fabricacao IS NOT NULL GROUP BY 1 HAVING sum(f.total) >= 100) a)
  )
$$;

-- Total do recorte (número de destaque).
CREATE FUNCTION api.resumo(grupo text DEFAULT NULL, uf text DEFAULT NULL, marca text DEFAULT NULL,
                           familia text DEFAULT NULL, competencia date DEFAULT NULL)
RETURNS TABLE (total bigint, marcas bigint, familias bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(sum(f.total), 0)::bigint, count(DISTINCT f.marca), count(DISTINCT (f.marca, f.familia))
  FROM mv_frota_uf_familia_ano f
  WHERE f.competencia = frota_competencia(resumo.competencia)
    AND (resumo.grupo   IS NULL OR f.grupo    = resumo.grupo)
    AND (resumo.uf      IS NULL OR f.uf_sigla = resumo.uf)
    AND (resumo.marca   IS NULL OR f.marca    = resumo.marca)
    AND (resumo.familia IS NULL OR f.familia  = resumo.familia)
$$;

-- Ranking de marcas.
CREATE FUNCTION api.marcas(grupo text DEFAULT NULL, uf text DEFAULT NULL, limite int DEFAULT 15,
                           competencia date DEFAULT NULL)
RETURNS TABLE (marca text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.marca, sum(f.total)::bigint
  FROM mv_frota_uf_familia_ano f
  WHERE f.competencia = frota_competencia(marcas.competencia)
    AND (marcas.grupo IS NULL OR f.grupo    = marcas.grupo)
    AND (marcas.uf    IS NULL OR f.uf_sigla = marcas.uf)
  GROUP BY 1 ORDER BY 2 DESC
  LIMIT least(greatest(coalesce(marcas.limite, 15), 1), 100)
$$;

-- Ranking de famílias de modelo (ONIX, GOL, CG...).
CREATE FUNCTION api.familias(grupo text DEFAULT NULL, uf text DEFAULT NULL, marca text DEFAULT NULL,
                             limite int DEFAULT 20, competencia date DEFAULT NULL)
RETURNS TABLE (marca text, familia text, tipo text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.marca, f.familia, mode() WITHIN GROUP (ORDER BY f.tipo), sum(f.total)::bigint
  FROM mv_frota_uf_familia_ano f
  WHERE f.competencia = frota_competencia(familias.competencia)
    AND (familias.grupo IS NULL OR f.grupo    = familias.grupo)
    AND (familias.uf    IS NULL OR f.uf_sigla = familias.uf)
    AND (familias.marca IS NULL OR f.marca    = familias.marca)
    AND f.familia <> ''
  GROUP BY 1, 2 ORDER BY 4 DESC
  LIMIT least(greatest(coalesce(familias.limite, 20), 1), 100)
$$;

-- Série por ano de fabricação (ano NULL = sem informação, fica de fora).
CREATE FUNCTION api.serie_ano(grupo text DEFAULT NULL, uf text DEFAULT NULL, marca text DEFAULT NULL,
                              familia text DEFAULT NULL, competencia date DEFAULT NULL)
RETURNS TABLE (ano smallint, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.ano_fabricacao, sum(f.total)::bigint
  FROM mv_frota_uf_familia_ano f
  WHERE f.competencia = frota_competencia(serie_ano.competencia)
    AND f.ano_fabricacao IS NOT NULL
    AND (serie_ano.grupo   IS NULL OR f.grupo    = serie_ano.grupo)
    AND (serie_ano.uf      IS NULL OR f.uf_sigla = serie_ano.uf)
    AND (serie_ano.marca   IS NULL OR f.marca    = serie_ano.marca)
    AND (serie_ano.familia IS NULL OR f.familia  = serie_ano.familia)
  GROUP BY 1 ORDER BY 1
$$;

-- Total por UF.
CREATE FUNCTION api.ufs(grupo text DEFAULT NULL, marca text DEFAULT NULL, familia text DEFAULT NULL,
                        competencia date DEFAULT NULL)
RETURNS TABLE (uf_sigla text, uf text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.uf_sigla::text, u.nome, sum(f.total)::bigint
  FROM mv_frota_uf_familia_ano f
  JOIN uf u ON u.sigla = f.uf_sigla
  WHERE f.competencia = frota_competencia(ufs.competencia)
    AND (ufs.grupo   IS NULL OR f.grupo   = ufs.grupo)
    AND (ufs.marca   IS NULL OR f.marca   = ufs.marca)
    AND (ufs.familia IS NULL OR f.familia = ufs.familia)
  GROUP BY 1, 2 ORDER BY 3 DESC
$$;

-- Municípios de uma UF (UF obrigatória: evita varrer o país inteiro).
CREATE FUNCTION api.municipios(uf text, grupo text DEFAULT NULL, marca text DEFAULT NULL,
                               limite int DEFAULT 30, competencia date DEFAULT NULL)
RETURNS TABLE (municipio text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m.municipio, sum(m.total)::bigint
  FROM mv_frota_municipio_marca m
  WHERE m.competencia = frota_competencia(municipios.competencia)
    AND m.uf_sigla = municipios.uf
    AND (municipios.grupo IS NULL OR m.grupo = municipios.grupo)
    AND (municipios.marca IS NULL OR m.marca = municipios.marca)
  GROUP BY 1 ORDER BY 2 DESC
  LIMIT least(greatest(coalesce(municipios.limite, 30), 1), 200)
$$;

-- ================================================================ explorador
-- Uma consulta = um JSON (`q`) com filtros, agrupamento, medidas, ordem e página. Exemplo:
--   {"marca":["CHEVROLET"],"municipio":["SP|CAMPINAS"],"ano_min":2015,"ano_max":2020,
--    "agrupar":["familia","ano"],"medidas":["idade_media"],"ordem":"-total","limite":50,"pagina":0}
-- Chaves compostas usam "|": municipio = "UF|NOME", familia = "MARCA|FAMILIA", modelo = "MARCA|FAMILIA|MODELO".
--
-- Segurança do SQL dinâmico: valores NUNCA entram no texto da consulta; vão como parâmetro ($1 = o JSON,
-- $2 = competência) e são lidos com json_array_elements_text. Só nomes de coluna fixos, escolhidos por
-- listas brancas abaixo, viram texto.
--
-- Roteamento: cada fonte cobre um conjunto de dimensões; vence a menor que cobre filtros + agrupamento.
-- A tabela bruta (22,9 mi de linhas) só entra com filtro seletivo; sem ele a API pede para refinar.

-- Dimensões que um filtro presente em q exige da fonte.
CREATE OR REPLACE FUNCTION public.frota_dims_filtro(q json) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(array_agg(d), '{}') FROM (
    SELECT d FROM unnest(ARRAY['grupo','tipo','uf','municipio','marca','familia','modelo']) d
    WHERE json_typeof(q->d) = 'array' AND json_array_length(q->d) > 0
    UNION ALL SELECT 'ano' WHERE q->>'ano_min' IS NOT NULL OR q->>'ano_max' IS NOT NULL
    UNION ALL SELECT 'importado' WHERE q->>'importado' IN ('true','false')
  ) s
$$;

-- WHERE com referências a $1 (o JSON). Valida tamanhos e formatos antes de montar.
CREATE OR REPLACE FUNCTION public.frota_where(q json) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  w text[] := ARRAY['competencia = $2'];
  d text;
BEGIN
  FOREACH d IN ARRAY ARRAY['grupo','tipo','uf','municipio','marca','familia','modelo'] LOOP
    IF json_typeof(q->d) = 'array' AND json_array_length(q->d) > 50 THEN
      RAISE EXCEPTION 'No máximo 50 valores por filtro (%).', d USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF coalesce(q->>'ano_min', '0') !~ '^\d{1,4}$' OR coalesce(q->>'ano_max', '0') !~ '^\d{1,4}$' THEN
    RAISE EXCEPTION 'ano_min e ano_max são anos com até 4 dígitos.' USING ERRCODE = '22023';
  END IF;

  IF 'grupo' = ANY (frota_dims_filtro(q)) THEN w := array_append(w, $w$grupo = ANY (ARRAY(SELECT json_array_elements_text($1->'grupo')))$w$); END IF;
  IF 'tipo'  = ANY (frota_dims_filtro(q)) THEN w := array_append(w, $w$tipo  = ANY (ARRAY(SELECT json_array_elements_text($1->'tipo')))$w$); END IF;
  IF 'uf'    = ANY (frota_dims_filtro(q)) THEN w := array_append(w, $w$uf_sigla::text = ANY (ARRAY(SELECT json_array_elements_text($1->'uf')))$w$); END IF;
  IF 'marca' = ANY (frota_dims_filtro(q)) THEN w := array_append(w, $w$marca = ANY (ARRAY(SELECT json_array_elements_text($1->'marca')))$w$); END IF;
  IF 'municipio' = ANY (frota_dims_filtro(q)) THEN w := array_append(w, $w$(uf_sigla::text, municipio) IN
       (SELECT split_part(v, '|', 1), split_part(v, '|', 2) FROM json_array_elements_text($1->'municipio') v)$w$); END IF;
  IF 'familia' = ANY (frota_dims_filtro(q)) THEN w := array_append(w, $w$(marca, familia) IN
       (SELECT split_part(v, '|', 1), split_part(v, '|', 2) FROM json_array_elements_text($1->'familia') v)$w$); END IF;
  IF 'modelo' = ANY (frota_dims_filtro(q)) THEN w := array_append(w, $w$(marca, familia, modelo) IN
       (SELECT split_part(v, '|', 1), split_part(v, '|', 2), split_part(v, '|', 3) FROM json_array_elements_text($1->'modelo') v)$w$); END IF;
  IF q->>'ano_min' IS NOT NULL THEN w := array_append(w, $w$ano_fabricacao >= ($1->>'ano_min')::smallint$w$); END IF;
  IF q->>'ano_max' IS NOT NULL THEN w := array_append(w, $w$ano_fabricacao <= ($1->>'ano_max')::smallint$w$); END IF;
  IF q->>'importado' IN ('true','false') THEN w := array_append(w, $w$importado = ($1->>'importado')::boolean$w$); END IF;
  RETURN array_to_string(w, ' AND ');
END $$;

-- Menor fonte que cobre `precisa`. Devolve tabela e coluna de quantidade; recusa a bruta sem filtro seletivo.
CREATE OR REPLACE FUNCTION public.frota_fonte(precisa text[], q json, OUT tabela text, OUT qtd text)
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE
  f text[] := frota_dims_filtro(q);
  amin int := (q->>'ano_min')::int;
  amax int := (q->>'ano_max')::int;
BEGIN
  qtd := 'total';
  IF precisa <@ ARRAY['grupo','tipo','marca','familia','modelo','importado'] THEN tabela := 'mv_frota_modelo';
  ELSIF precisa <@ ARRAY['uf','grupo','tipo','marca','familia','ano'] THEN tabela := 'mv_frota_uf_familia_ano';
  ELSIF precisa <@ ARRAY['uf','municipio','grupo','tipo','marca'] THEN tabela := 'mv_frota_municipio_marca';
  ELSIF precisa <@ ARRAY['uf','grupo','tipo','marca','familia','modelo','ano','importado'] THEN tabela := 'mv_frota_uf_modelo_ano';
  ELSE
    IF to_regclass('public.frota') IS NULL THEN
      RAISE EXCEPTION 'Município cruzado com modelo, ano ou origem não está disponível nesta instalação.' USING ERRCODE = '22023';
    END IF;
    IF NOT (f && ARRAY['municipio','marca','familia','modelo'] OR (amin IS NOT NULL AND amax IS NOT NULL AND amax - amin <= 5)) THEN
      RAISE EXCEPTION 'Para cruzar município com modelo, ano ou origem, escolha também um município, uma marca, um modelo ou um intervalo de até 6 anos.'
        USING ERRCODE = '22023', HINT = 'refinar';
    END IF;
    tabela := 'vw_frota';
    qtd := 'quantidade';
  END IF;
END $$;

-- Expressões fixas de cada dimensão agrupável (nome lógico -> coluna e dependências).
CREATE OR REPLACE FUNCTION public.frota_cols(agrupar text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  -- município precisa da UF (nomes se repetem entre estados); família e versão precisam da marca.
  SELECT coalesce(array_agg(c ORDER BY o), '{}') FROM (
    SELECT c, min(o) AS o FROM (
      SELECT x.c, a.o * 10 + x.k AS o
      FROM unnest(agrupar) WITH ORDINALITY a(d, o)
      CROSS JOIN LATERAL unnest(CASE a.d
        WHEN 'municipio' THEN ARRAY['uf','municipio']
        WHEN 'familia'   THEN ARRAY['marca','familia']
        WHEN 'modelo'    THEN ARRAY['marca','familia','modelo']
        ELSE ARRAY[a.d] END) WITH ORDINALITY x(c, k)
    ) s GROUP BY c
  ) t
$$;

CREATE OR REPLACE FUNCTION public.frota_col_sql(c text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE c WHEN 'uf' THEN 'uf_sigla::text AS uf' WHEN 'ano' THEN 'ano_fabricacao AS ano' ELSE c END
$$;

CREATE FUNCTION api.consulta(q json DEFAULT '{}') RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  dims_ok   CONSTANT text[] := ARRAY['grupo','tipo','uf','municipio','marca','familia','modelo','ano','importado'];
  -- Sem repetição, na ordem pedida.
  agrupar   text[] := ARRAY(SELECT v FROM json_array_elements_text(coalesce(q->'agrupar', '[]')) WITH ORDINALITY a(v, o)
                            GROUP BY v ORDER BY min(o));
  medidas   text[] := ARRAY(SELECT DISTINCT v FROM json_array_elements_text(coalesce(q->'medidas', '[]')) v);
  cols      text[];
  precisa   text[];
  fonte     record;
  comp      date := frota_competencia((q->>'competencia')::date);
  ref       int;
  sel       text[] := '{}';
  ordem     text := coalesce(q->>'ordem', '-total');
  ordem_col text;
  ord       text;
  limite    int := least(greatest(coalesce((q->>'limite')::int, 50), 1), 500);
  pagina    int := least(greatest(coalesce((q->>'pagina')::int, 0), 0), 2000);
  c         text;
  sql       text;
  out       json;
BEGIN
  IF NOT agrupar <@ dims_ok OR cardinality(agrupar) > 4 THEN
    RAISE EXCEPTION 'agrupar aceita até 4 de: %', array_to_string(dims_ok, ', ') USING ERRCODE = '22023';
  END IF;
  IF NOT medidas <@ ARRAY['idade_media','pct_importado'] THEN
    RAISE EXCEPTION 'medidas aceita: idade_media, pct_importado' USING ERRCODE = '22023';
  END IF;
  cols := frota_cols(agrupar);

  precisa := frota_dims_filtro(q) || cols;
  IF 'idade_media' = ANY (medidas) THEN precisa := precisa || 'ano'::text; END IF;
  IF 'pct_importado' = ANY (medidas) THEN precisa := precisa || 'importado'::text; END IF;
  fonte := frota_fonte(precisa, q);
  ref := extract(year FROM comp)::int;

  FOREACH c IN ARRAY cols LOOP sel := sel || frota_col_sql(c); END LOOP;
  sel := sel || format('sum(%I)::bigint AS total', fonte.qtd);
  IF 'idade_media' = ANY (medidas) THEN
    sel := sel || format('round((sum(%1$I::bigint * (%2$s - ano_fabricacao)) FILTER (WHERE ano_fabricacao IS NOT NULL))::numeric
                          / nullif(sum(%1$I) FILTER (WHERE ano_fabricacao IS NOT NULL), 0), 1) AS idade_media', fonte.qtd, ref);
  END IF;
  IF 'pct_importado' = ANY (medidas) THEN
    sel := sel || format('round(coalesce(sum(%1$I) FILTER (WHERE importado), 0)::numeric / nullif(sum(%1$I), 0), 4) AS pct_importado', fonte.qtd);
  END IF;

  ordem_col := ltrim(ordem, '-');
  IF NOT (ordem_col = 'total' OR ordem_col = ANY (cols) OR ordem_col = ANY (medidas)) THEN
    RAISE EXCEPTION 'ordem deve ser total, uma coluna agrupada ou uma medida pedida (prefixo - para decrescente).' USING ERRCODE = '22023';
  END IF;

  -- Ordem da página: a coluna pedida e, para desempate estável, as colunas agrupadas.
  ord := quote_ident(ordem_col) || CASE WHEN left(ordem, 1) = '-' THEN ' DESC' ELSE ' ASC' END || ' NULLS LAST'
         || (SELECT coalesce(string_agg(', ' || quote_ident(x), ''), '') FROM unnest(cols) x);

  -- Top-N (ORDER BY + LIMIT) em vez de janela: ordena só a página, não o milhão de grupos.
  sql := format(
    'WITH base AS MATERIALIZED (SELECT %1$s FROM %2$I WHERE %3$s %4$s)
     SELECT json_build_object(
       ''fonte'', %2$L, ''competencia'', $2,
       ''grupos'', (SELECT count(*) FROM base),
       ''soma'', (SELECT coalesce(sum(total), 0) FROM base),
       ''linhas'', coalesce((SELECT json_agg(o ORDER BY %5$s) FROM (
           SELECT * FROM base ORDER BY %5$s LIMIT %6$s OFFSET %7$s) o), ''[]''))',
    array_to_string(sel, ', '), fonte.tabela, frota_where(q),
    CASE WHEN cardinality(cols) > 0 THEN 'GROUP BY ' || array_to_string(ARRAY(SELECT i::text FROM generate_series(1, cardinality(cols)) i), ', ') ELSE '' END,
    ord, limite, limite * pagina);
  EXECUTE sql INTO out USING q, comp;
  RETURN out;
END $$;

-- Números dos cartões. Cada indicador usa a menor fonte que o responde; se só a bruta responderia e o filtro
-- não é seletivo, aquele indicador volta null (os outros seguem).
CREATE FUNCTION api.indicadores(q json DEFAULT '{}') RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  f     text[] := frota_dims_filtro(q);
  comp  date := frota_competencia((q->>'competencia')::date);
  w     text := frota_where(q);
  ref   int := extract(year FROM comp)::int;
  r     json := '{}';
  part  json;
  fonte record;
BEGIN
  -- Total, marcas, famílias e versões.
  BEGIN
    fonte := frota_fonte(f || ARRAY['marca','familia','modelo'], q);
    EXECUTE format('SELECT json_build_object(''total'', coalesce(sum(%1$I), 0)::bigint, ''marcas'', count(DISTINCT marca),
                      ''familias'', count(DISTINCT (marca, familia)) FILTER (WHERE familia <> ''''),
                      ''modelos'', count(DISTINCT (marca, familia, modelo))) FROM %2$I WHERE %3$s', fonte.qtd, fonte.tabela, w)
      INTO part USING q, comp;
  EXCEPTION WHEN invalid_parameter_value THEN
    fonte := frota_fonte(f, q);  -- sem versão: ao menos o total
    EXECUTE format('SELECT json_build_object(''total'', coalesce(sum(%1$I), 0)::bigint) FROM %2$I WHERE %3$s', fonte.qtd, fonte.tabela, w)
      INTO part USING q, comp;
  END;
  r := part;

  -- Família líder.
  BEGIN
    fonte := frota_fonte(f || ARRAY['marca','familia'], q);
    EXECUTE format('SELECT json_build_object(''marca'', marca, ''familia'', familia, ''total'', t) FROM (
                      SELECT marca, familia, sum(%1$I)::bigint t FROM %2$I WHERE %3$s AND familia <> ''''
                      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 1) s', fonte.qtd, fonte.tabela, w)
      INTO part USING q, comp;
    r := (r::jsonb || jsonb_build_object('lider', part))::json;
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Municípios com ao menos um veículo do recorte.
  BEGIN
    fonte := frota_fonte(f || ARRAY['municipio'], q);
    EXECUTE format('SELECT count(DISTINCT (uf_sigla, municipio)) FROM %I WHERE %s', fonte.tabela, w) INTO part USING q, comp;
    r := (r::jsonb || jsonb_build_object('municipios', part))::json;
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Idade média (anos desde a fabricação, só quem tem ano informado).
  BEGIN
    fonte := frota_fonte(f || ARRAY['ano'], q);
    EXECUTE format('SELECT round((sum(%1$I::bigint * (%4$s - ano_fabricacao)) FILTER (WHERE ano_fabricacao IS NOT NULL))::numeric
                      / nullif(sum(%1$I) FILTER (WHERE ano_fabricacao IS NOT NULL), 0), 1) FROM %2$I WHERE %3$s',
                   fonte.qtd, fonte.tabela, w, ref) INTO part USING q, comp;
    r := (r::jsonb || jsonb_build_object('idade_media', part))::json;
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Participação de importados.
  BEGIN
    fonte := frota_fonte(f || ARRAY['importado'], q);
    EXECUTE format('SELECT round(coalesce(sum(%1$I) FILTER (WHERE importado), 0)::numeric / nullif(sum(%1$I), 0), 4) FROM %2$I WHERE %3$s',
                   fonte.qtd, fonte.tabela, w) INTO part USING q, comp;
    r := (r::jsonb || jsonb_build_object('pct_importado', part))::json;
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Frota nacional inteira da competência (base do "% do Brasil").
  r := (r::jsonb || jsonb_build_object('total_brasil',
         (SELECT sum(total)::bigint FROM mv_frota_modelo WHERE competencia = comp),
         'competencia', comp))::json;
  RETURN r;
END $$;

-- Sugestões da caixa de busca. `busca` pode ter até 4 termos separados por vírgula ("onix, campinas"):
-- cada sugestão diz de qual termo veio (`termo`, a partir de 0). `apenas` restringe a um campo;
-- `marcas`/`ufs` restringem o contexto (famílias de uma marca, municípios de um estado).
-- Texto vazio + `apenas` = os maiores daquele campo.
CREATE FUNCTION api.sugestoes(busca text DEFAULT '', apenas text DEFAULT NULL, marcas text[] DEFAULT NULL,
                              ufs text[] DEFAULT NULL, limite int DEFAULT 6)
RETURNS TABLE (termo int, campo text, chave text, rotulo text, contexto text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH p AS (
    SELECT least(greatest(coalesce(sugestoes.limite, 6), 1), 30) AS n
  ), termos AS (
    SELECT (row_number() OVER (ORDER BY o) - 1)::int AS t, b FROM (
      SELECT o, upper(trim(x)) AS b
      FROM unnest(string_to_array(left(coalesce(sugestoes.busca, ''), 160), ',')) WITH ORDINALITY u(x, o)
      WHERE length(trim(x)) >= 2
    ) s
    UNION ALL SELECT 0, '' WHERE sugestoes.apenas IS NOT NULL AND trim(coalesce(sugestoes.busca, '')) = ''
  ), hits AS (
    SELECT t.t, m.campo, m.chave, m.rotulo,
           CASE m.campo WHEN 'municipio' THEN m.uf_sigla WHEN 'marca' THEN NULL ELSE m.marca END AS contexto,
           m.total,
           row_number() OVER (PARTITION BY t.t, m.campo
                              ORDER BY (m.rotulo = t.b) DESC, (m.rotulo LIKE replace(replace(t.b, '%', '\%'), '_', '\_') || '%') DESC,
                                       m.total DESC) AS rk
    FROM (SELECT * FROM termos WHERE t < 4) t
    JOIN mv_busca m ON m.rotulo LIKE '%' || replace(replace(t.b, '%', '\%'), '_', '\_') || '%'
    WHERE m.rotulo <> ''
      AND (m.total >= 10 OR m.rotulo = t.b)  -- cadastro com 1 ou 2 veículos é quase sempre erro de digitação
      AND (sugestoes.apenas IS NULL OR m.campo = sugestoes.apenas)
      AND (sugestoes.marcas IS NULL OR m.campo NOT IN ('familia','modelo') OR m.marca = ANY (sugestoes.marcas))
      AND (sugestoes.ufs IS NULL OR m.campo <> 'municipio' OR m.uf_sigla = ANY (sugestoes.ufs))
  )
  SELECT h.t, h.campo, h.chave, h.rotulo, h.contexto, h.total FROM hits h, p
  WHERE h.rk <= p.n
  ORDER BY h.t, array_position(ARRAY['marca','familia','municipio','modelo'], h.campo), h.rk
$$;

REVOKE EXECUTE ON FUNCTION public.frota_dims_filtro, public.frota_where, public.frota_fonte, public.frota_cols,
  public.frota_col_sql, public.frota_competencia FROM PUBLIC;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA api FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.opcoes, api.resumo, api.marcas, api.familias, api.serie_ano, api.ufs, api.municipios,
  api.consulta, api.indicadores, api.sugestoes
  TO web_anon;

COMMENT ON SCHEMA api IS 'Frota de veículos SENATRAN (RENAVAM) por UF, município, marca, família e ano. Somente leitura.';

NOTIFY pgrst, 'reload schema';

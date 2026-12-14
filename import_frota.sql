-- Importador SENATRAN: "Frota por UF, Município, Marca/Modelo e Ano".
--
-- Uso (de qualquer pasta; o diretório do TXT precisa estar montado em /import no container):
--   docker exec -i frota-postgres psql -U frota -d frota \
--     -v arquivo=/import/I_Frota_por_UF_Municipio_Marca_e_Modelo_Ano_Outubro_2026.TXT \
--     -v competencia=2026-10-01 < import_frota.sql
--
-- Estratégia:
--   1. COPY server-side (arquivo lido direto pelo Postgres, sem passar por rede/cliente) numa staging UNLOGGED só com texto.
--   2. Um único INSERT...SELECT normaliza tudo numa tabela UNLOGGED (sem WAL por linha).
--   3. SET LOGGED + índices construídos depois da carga (build ordenado em lote, paralelo).
--   4. ATTACH PARTITION na tabela-mãe `frota` (particionada por competência). Recarregar um mês = troca só a partição dele.
-- Idempotente: rodar de novo para a mesma competência substitui a partição.

\set ON_ERROR_STOP on
\timing on

SELECT 'frota_' || to_char(:'competencia'::date, 'YYYY_MM') AS part \gset

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------- dimensões
CREATE TABLE IF NOT EXISTS uf (
  nome   text PRIMARY KEY,   -- como vem no arquivo (sem acento)
  sigla  char(2) NOT NULL UNIQUE,
  regiao text NOT NULL
);
INSERT INTO uf (nome, sigla, regiao) VALUES
  ('ACRE','AC','NORTE'),('AMAPA','AP','NORTE'),('AMAZONAS','AM','NORTE'),('PARA','PA','NORTE'),
  ('RONDONIA','RO','NORTE'),('RORAIMA','RR','NORTE'),('TOCANTINS','TO','NORTE'),
  ('ALAGOAS','AL','NORDESTE'),('BAHIA','BA','NORDESTE'),('CEARA','CE','NORDESTE'),('MARANHAO','MA','NORDESTE'),
  ('PARAIBA','PB','NORDESTE'),('PERNAMBUCO','PE','NORDESTE'),('PIAUI','PI','NORDESTE'),
  ('RIO GRANDE DO NORTE','RN','NORDESTE'),('SERGIPE','SE','NORDESTE'),
  ('DISTRITO FEDERAL','DF','CENTRO-OESTE'),('GOIAS','GO','CENTRO-OESTE'),('MATO GROSSO','MT','CENTRO-OESTE'),
  ('MATO GROSSO DO SUL','MS','CENTRO-OESTE'),
  ('ESPIRITO SANTO','ES','SUDESTE'),('MINAS GERAIS','MG','SUDESTE'),('RIO DE JANEIRO','RJ','SUDESTE'),('SAO PAULO','SP','SUDESTE'),
  ('PARANA','PR','SUL'),('RIO GRANDE DO SUL','RS','SUL'),('SANTA CATARINA','SC','SUL')
ON CONFLICT (nome) DO NOTHING;

-- Prefixos do RENAVAM -> nome da marca unificado. Edite e rode de novo para ajustar.
CREATE TABLE IF NOT EXISTS marca_alias (
  de   text PRIMARY KEY,
  para text NOT NULL
);
INSERT INTO marca_alias (de, para) VALUES
  ('GM','CHEVROLET'),('CHEV','CHEVROLET'),
  ('VW','VOLKSWAGEN'),('VOLKS','VOLKSWAGEN'),
  ('M.BENZ','MERCEDES-BENZ'),('MBENZ','MERCEDES-BENZ'),('MERCEDES','MERCEDES-BENZ'),('MB','MERCEDES-BENZ'),
  ('MMC','MITSUBISHI'),('JTA','SUZUKI'),('LR','LAND ROVER'),('CAOACHERY','CAOA CHERY'),
  ('HARLEY','HARLEY-DAVIDSON'),('HD','HARLEY-DAVIDSON')
ON CONFLICT (de) DO NOTHING;

-- ---------------------------------------------------------------- tabela-mãe
CREATE TABLE IF NOT EXISTS frota (
  competencia     date     NOT NULL,
  quantidade      integer  NOT NULL,
  ano_fabricacao  smallint,            -- NULL = "Sem Informação" / "Não Identificado" / "Não se Aplica"
  importado       boolean  NOT NULL,   -- prefixo I/ ou IMP/
  uf_sigla        char(2),             -- NULL quando a UF é "Sem Informação" etc.
  uf              text     NOT NULL,
  municipio       text     NOT NULL,
  marca           text     NOT NULL,   -- já unificada (GM/CHEV -> CHEVROLET, VW -> VOLKSWAGEN...)
  familia         text     NOT NULL,   -- 1ª palavra do modelo (ONIX, GOL, CG...)
  modelo          text     NOT NULL,
  implemento      text,                -- REBOQUE (R/, REB/) | SEMIRREBOQUE (SR/) | NULL
  marca_modelo    text     NOT NULL    -- valor original do RENAVAM
) PARTITION BY LIST (competencia);

CREATE INDEX IF NOT EXISTS frota_marca_familia_modelo_idx ON frota (marca, familia, modelo) INCLUDE (quantidade);
CREATE INDEX IF NOT EXISTS frota_uf_municipio_idx         ON frota (uf_sigla, municipio);
CREATE INDEX IF NOT EXISTS frota_ano_idx                  ON frota (ano_fabricacao);
CREATE INDEX IF NOT EXISTS frota_marca_modelo_trgm_idx    ON frota USING gin (marca_modelo gin_trgm_ops);

-- ---------------------------------------------------------------- 1. staging
DROP TABLE IF EXISTS stg_frota;
CREATE UNLOGGED TABLE stg_frota (uf text, municipio text, marca_modelo text, ano text, qtd text);

-- FORMAT text (não csv): o arquivo tem aspas soltas dentro de nomes de modelo e nenhuma barra invertida.
COPY stg_frota FROM :'arquivo' WITH (FORMAT text, DELIMITER ';', HEADER true, ENCODING 'UTF8');

-- ---------------------------------------------------------------- 2. partição nova, UNLOGGED durante a carga
DROP TABLE IF EXISTS :"part";
CREATE UNLOGGED TABLE :"part" (LIKE frota INCLUDING DEFAULTS INCLUDING CONSTRAINTS);

INSERT INTO :"part" (competencia, quantidade, ano_fabricacao, importado, uf_sigla, uf, municipio,
                     marca, familia, modelo, implemento, marca_modelo)
SELECT :'competencia'::date,
       x.qtd::numeric::integer,
       CASE WHEN x.ano ~ '^\d{4}$' THEN x.ano::smallint END,
       x.importado,
       u.sigla,
       x.uf,
       x.municipio,
       coalesce(a.para, x.marca_raw),
       split_part(x.modelo, ' ', 1),
       x.modelo,
       x.implemento,
       x.marca_modelo
FROM (
  SELECT r.*,
         -- "HONDA/CG 160" -> marca antes da barra. "I/TOYOTA HILUX SRV" (sem 2ª barra) -> marca = 1ª palavra.
         CASE WHEN strpos(r.resto, '/') > 0 THEN split_part(r.resto, '/', 1)
              ELSE split_part(r.resto, ' ', 1) END AS marca_raw,
         btrim(CASE WHEN strpos(r.resto, '/') > 0 THEN substr(r.resto, strpos(r.resto, '/') + 1)
                    WHEN strpos(r.resto, ' ') > 0 THEN substr(r.resto, strpos(r.resto, ' ') + 1)
                    ELSE '' END) AS modelo
  FROM (
    SELECT s.uf, s.municipio, s.ano, s.qtd, s.marca_modelo,
           s.marca_modelo ~ '^(I|IMP)/' AS importado,
           CASE split_part(s.marca_modelo, '/', 1)
             WHEN 'R' THEN 'REBOQUE' WHEN 'REB' THEN 'REBOQUE' WHEN 'SR' THEN 'SEMIRREBOQUE' END AS implemento,
           CASE WHEN s.marca_modelo ~ '^(I|IMP|R|SR|REB)/'
                THEN substr(s.marca_modelo, strpos(s.marca_modelo, '/') + 1)
                ELSE s.marca_modelo END AS resto
    FROM stg_frota s
  ) r
) x
LEFT JOIN uf u          ON u.nome = x.uf
LEFT JOIN marca_alias a ON a.de   = x.marca_raw;

DROP TABLE stg_frota;

-- ---------------------------------------------------------------- 3. durável + índices em lote
ALTER TABLE :"part" SET LOGGED;

SET maintenance_work_mem = '4GB';
SET max_parallel_maintenance_workers = 6;
CREATE INDEX ON :"part" (marca, familia, modelo) INCLUDE (quantidade);
CREATE INDEX ON :"part" (uf_sigla, municipio);
CREATE INDEX ON :"part" (ano_fabricacao);
CREATE INDEX ON :"part" USING gin (marca_modelo gin_trgm_ops);

-- CHECK antes do ATTACH evita que o Postgres varra 23M linhas para validar a partição.
ALTER TABLE :"part" ADD CONSTRAINT competencia_chk CHECK (competencia = :'competencia'::date);
ALTER TABLE frota ATTACH PARTITION :"part" FOR VALUES IN (:'competencia');
ALTER TABLE :"part" DROP CONSTRAINT competencia_chk;

VACUUM (ANALYZE) :"part";

-- ---------------------------------------------------------------- 4. tipo de veículo + agregados
-- Classificação, vw_frota e as views mv_* vivem em tipos_veiculo.sql. Se já foi instalado, reclassifica
-- (pega famílias novas do mês) e atualiza os agregados. Na primeira instalação, rode tipos_veiculo.sql depois deste.
SELECT to_regprocedure('reclassificar()') IS NOT NULL AS tem_classificacao \gset
\if :tem_classificacao
CALL reclassificar();
\endif

SELECT competencia, count(*) AS linhas, sum(quantidade) AS veiculos FROM frota GROUP BY 1 ORDER BY 1;

-- Classificação de tipo de veículo (categorias SENATRAN) por marca + família.
--
-- O arquivo de marca/modelo do RENAVAM não traz o tipo. Aqui ele é inferido por regras com prioridade:
--   regra_tipo  (editável)  -> reclassificar() -> familia_tipo (marca, familia, tipo) -> vw_frota / mv_*
-- Menor prioridade vence. Convenção: 10 família exata, 20-30 regex dentro da marca, 40 regex em qualquer marca,
-- 90 padrão da marca. Sem regra = NAO_CLASSIFICADO.
-- Regex são ancoradas automaticamente (^(...)$).
--
-- Uso: docker exec -i frota-postgres psql -U frota -d frota < tipos_veiculo.sql
-- Ajustar: edite/insira em regra_tipo e rode CALL reclassificar();  (segundos, não reescreve a tabela frota)

\set ON_ERROR_STOP on
\timing on

-- ---------------------------------------------------------------- categorias
CREATE TABLE IF NOT EXISTS tipo_veiculo (
  tipo  text PRIMARY KEY,   -- mesmo nome da planilha "Frota por município e tipo"
  grupo text NOT NULL       -- CARRO | MOTO | PESADO | IMPLEMENTO | OUTROS | NAO_CLASSIFICADO
);
INSERT INTO tipo_veiculo (tipo, grupo) VALUES
  ('AUTOMOVEL','CARRO'),('CAMINHONETE','CARRO'),('CAMIONETA','CARRO'),('UTILITARIO','CARRO'),
  ('MOTOCICLETA','MOTO'),('MOTONETA','MOTO'),('CICLOMOTOR','MOTO'),('TRICICLO','MOTO'),('QUADRICICLO','MOTO'),('SIDE-CAR','MOTO'),
  ('CAMINHAO','PESADO'),('CAMINHAO TRATOR','PESADO'),('ONIBUS','PESADO'),('MICRO-ONIBUS','PESADO'),('CHASSI PLATAF','PESADO'),('BONDE','PESADO'),
  ('REBOQUE','IMPLEMENTO'),('SEMI-REBOQUE','IMPLEMENTO'),
  ('TRATOR RODAS','OUTROS'),('TRATOR ESTEI','OUTROS'),('OUTROS','OUTROS'),
  ('NAO_CLASSIFICADO','NAO_CLASSIFICADO')
ON CONFLICT (tipo) DO UPDATE SET grupo = EXCLUDED.grupo;

CREATE TABLE IF NOT EXISTS regra_tipo (
  id         serial PRIMARY KEY,
  prioridade int  NOT NULL,
  marca_re   text NOT NULL,
  familia_re text NOT NULL,
  tipo       text NOT NULL REFERENCES tipo_veiculo
);

CREATE TABLE IF NOT EXISTS familia_tipo (
  marca    text NOT NULL,
  familia  text NOT NULL,
  tipo     text NOT NULL REFERENCES tipo_veiculo,
  regra_id int,
  PRIMARY KEY (marca, familia)
);

-- ---------------------------------------------------------------- regras
TRUNCATE regra_tipo RESTART IDENTITY;
INSERT INTO regra_tipo (prioridade, marca_re, familia_re, tipo) VALUES
-- ===== padrões por marca (90)
(90, 'YAMAHA|DAFRA|SHINERAY|SUNDOWN|KASINSKI|KAWASAKI|HAOJIAN|JINCHENG|JTZ|MOTTU|HARLEY DAVIDSON|HARLEY-DAVIDSON|TRIUMPH|DUCATI|KTM|BAJAJ|ATMAN|AVA|BRAMONT|DAELIM|DAJIANG|DAYUN|FYM|GARINNI|HYOSUNG|IROS|YINXIANG|JIALING|JTA-SUZUKI|LONCIN|RE|ROYAL|TVS|YINGANG|HONDA|SUZUKI|AGRALE|HAOBAO|FLASH|BRANDY|SOUSA|MV AGUSTA|BENELLI|ZONTES|VOLTZ|AMAZONAS|BUELL|INDIAN|HUSQVARNA|APRILIA|KYMCO|SYM|LIFAN MOTOS|MOTO TRAXX|TRAXX|MIZA|GARINNI', '.*', 'MOTOCICLETA'),
(90, 'CALOI|MONARK|BASHAN|CHARMING|XINLING|HERO|WUYANG|HUARI|GCX|AIMA|VAMMO|VMOTO|MORE|CICLOMOTOR|CTM', '.*', 'CICLOMOTOR'),
(90, 'PIAGGIO|BP|PGO|TGB|HTA', '.*', 'MOTONETA'),
(90, 'SOUZA', '.*', 'TRICICLO'),
(90, 'SC', '.*', 'SIDE-CAR'),
(90, 'SE', '.*', 'SEMI-REBOQUE'),
(90, 'MO|MR|MON', '.*', 'OUTROS'),
(90, 'M\.A\.', '.*', 'TRATOR RODAS'),
(90, 'CHEVROLET|FIAT|FORD|VOLKSWAGEN|RENAULT|HYUNDAI|TOYOTA|NISSAN|PEUGEOT|CITROEN|AUDI|BYD|CAOA CHERY|CHERY|ALFA|CHRYSLER|DODGE|DODGE JOURNEY R|GWM|GAC|GEELY|JAC|JAECOO|JAG|JAGUAR|LIFAN|LPM|MINI|MITSUBISHI|OMODA|PORSCHE|SEAT|SMART|SUBARU|DAEWOO|LADA|MAZDA|DENZA|CAOACHANGAN|JETOUR|FYBER|KIA|BMW|LEXUS|TESLA|FERRARI|LAMBORGHINI|MASERATI|BENTLEY|ROLLS ROYCE|ASTON MARTIN|MCLAREN|PUMA|MIURA|DKW|DKW-VEMAG|SIMCA|ACURA|INFINITI|ROVER|SKODA|LANCIA|OPEL|ZEEKR|LEAPMOTOR|NETA|XPENG', '.*', 'AUTOMOVEL'),
(90, 'JEEP|LAND ROVER|TROLLER|WILLYS|GURGEL|SSANGYONG|JPX|ENGESA|HUMMER', '.*', 'UTILITARIO'),
(90, 'RAM|HAFEI|EFFA|CHANGAN|JINBEI', '.*', 'CAMINHONETE'),
(90, 'ASIA', '.*', 'CAMIONETA'),
(90, 'MERCEDES-BENZ|IVECO|IVECOFIAT|FOTON|GMC|SINOTRUK|SHACMAN|JAC MOTORS|INTERNATIONAL|FORD TRUCKS', '.*', 'CAMINHAO'),
(90, 'SCANIA|DAF|VOLVO|MAN', '.*', 'CAMINHAO TRATOR'),
(90, 'MARCOPOLO|MPOLO', '.*', 'MICRO-ONIBUS'),
(90, 'M\.BENZ313CDI', '.*', 'CAMINHONETE'),

-- ===== carrocerias de ônibus, em qualquer marca de chassi (40)
(40, '.*', 'MPOLO|COMIL|INDUSCAR|NEOBUS|BUSSCAR|CAIO|CIFERAL|IRIZAR|THAMCO|NIELSON|ELDORADO|MARCOPOLO', 'ONIBUS'),
(40, '.*', 'VOLARE|MASCA', 'MICRO-ONIBUS'),

-- ===== MOTOR-CASA traz o tipo no lugar do modelo (10)
(10, 'MOTOR-CASA', 'ONIBUS', 'ONIBUS'),
(10, 'MOTOR-CASA', 'MICROONIBUS', 'MICRO-ONIBUS'),
(10, 'MOTOR-CASA', 'CAMINHAO', 'CAMINHAO'),
(10, 'MOTOR-CASA', 'CAMINHONETE', 'CAMINHONETE'),
(10, 'MOTOR-CASA', 'CAMIONETA', 'CAMIONETA'),

-- ===== CHEVROLET
(10, 'CHEVROLET', 'S10|MONTANA|CHEVROLET|D20|C20|D10|C10|A10|A20|SILVERADO|CHEVY|C14|C15|D15|MARAJO_PICKUP', 'CAMINHONETE'),
(10, 'CHEVROLET', 'BLAZER|TRAILBLAZER|VERANEIO|BONANZA|BRASINCA', 'UTILITARIO'),
(10, 'CHEVROLET', 'TRAFIC|SPACE', 'CAMIONETA'),
(30, 'CHEVROLET', '[A-Z]?\d{2,5}[A-Z]?', 'CAMINHAO'),

-- ===== FIAT
(10, 'FIAT', 'STRADA|TORO|FIORINO|FIOR|PICK-UP|TITANO|CITY', 'CAMINHONETE'),
(10, 'FIAT', 'DOBLO', 'CAMIONETA'),
(10, 'FIAT', 'DUCATO|SCUDO', 'CAMINHONETE'),
(10, 'FIAT', 'FNM|190|70|80|120|130|140|180', 'CAMINHAO'),

-- ===== FORD
(10, 'FORD', 'RANGER|PAMPA|F1000|F1000S|COURIER|F250|F100|F100A|MAVERICK|F75|F150', 'CAMINHONETE'),
(10, 'FORD', 'JEEP|RURAL|BRONCO|EXPLORER', 'UTILITARIO'),
(10, 'FORD', 'TRANSIT', 'CAMIONETA'),
(10, 'FORD', 'B', 'ONIBUS'),
(30, 'FORD', 'CARGO.*|F|F?\d{3,5}', 'CAMINHAO'),

-- ===== VOLKSWAGEN
(10, 'VOLKSWAGEN', 'SAVEIRO|NOVA|AMAROK', 'CAMINHONETE'),
(10, 'VOLKSWAGEN', 'KOMBI|VAN', 'CAMIONETA'),
(10, 'VOLKSWAGEN', '15\.190', 'ONIBUS'),
(10, 'VOLKSWAGEN', 'DELIVERY|EXPRESS|WORKER|CONSTELLATION|METEOR', 'CAMINHAO'),
(20, 'VOLKSWAGEN', '18\.310|19\.\d{3}|25\.\d{3}|28\.\d{3}|29\.\d{3}|33\.\d{3}', 'CAMINHAO TRATOR'),
(30, 'VOLKSWAGEN', '\d{1,2}\.\d{2,3}E?', 'CAMINHAO'),

-- ===== MERCEDES-BENZ (padrão caminhão)
(10, 'MERCEDES-BENZ', 'BENZ|AMG|SLK|ML|CLA200|E320', 'AUTOMOVEL'),
(20, 'MERCEDES-BENZ', '(A|B|C|E|S|CL|CLA|CLK|CLS|GLA|GLB|GLC|GLE|GLK|GLS|SL|SLC)(\d{2,3}.*)?', 'AUTOMOVEL'),
(10, 'MERCEDES-BENZ', 'LS|ACTROS|AXOR|AX0R|AROCS|1938|1935|1634|1941|2040|1944', 'CAMINHAO TRATOR'),
(10, 'MERCEDES-BENZ', 'OF|O|OH|LPO|OF1418|OF1721|OF1519|OF1722|O500|MASCA', 'ONIBUS'),
(10, 'MERCEDES-BENZ', 'LO|LO814|LO915|LO916', 'MICRO-ONIBUS'),
(20, 'MERCEDES-BENZ', '\d{3}(D|CDI)?SPRINTERM|SPRINTERM|310D|312D|417|415CDI|416CDI|515CDI', 'MICRO-ONIBUS'),
(20, 'MERCEDES-BENZ', '\d{3}(D|CDI)?SPRINTERF|SPRINTERF|SPRINTER|516SPRINTER|517|31\dCDI.*|416|415', 'CAMINHONETE'),

-- ===== HONDA (padrão moto)
(10, 'HONDA', 'CIVIC|FIT|HR-V|CITY|WR-V|CR-V|ACCORD|ZR-V|CRV|HRV|WRV|ODYSSEY|PRELUDE', 'AUTOMOVEL'),
(10, 'HONDA', 'BIZ|C100|PCX|ELITE|LEAD|ADV|SH|C125|X-ADV|FORZA|BIZ125|BIZ100', 'MOTONETA'),
(10, 'HONDA', 'FUSCO|CG160START', 'TRICICLO'),

-- ===== YAMAHA
(10, 'YAMAHA', 'NEO|NMAX|XMAX|FLUO|AEROX|BWS|RAY|T115|CRYPTON|YA|TMAX|AXIS|T105', 'MOTONETA'),
(10, 'YAMAHA', 'CY|JOG', 'CICLOMOTOR'),

-- ===== outras motos
(10, 'DAFRA', 'CITYCOM|MAXSYM|CRUISYM|SMART|CITYCLASS|SUPER|LASER', 'MOTONETA'),
(10, 'DAFRA', 'ZIG', 'CICLOMOTOR'),
(10, 'SHINERAY', '50Q|XY50Q|XY50Q-2|XY|PHOENIX', 'CICLOMOTOR'),
(10, 'TRAXX|MOTO TRAXX', 'JL50|JL50Q|JL50Q-9|JL50Q-8|JL50Q-2', 'CICLOMOTOR'),
(10, 'SUNDOWN', 'WEB|FUTURE', 'MOTONETA'),
(10, 'KASINSKI', 'SOFT|PRIMA|WIN|SUPER', 'MOTONETA'),
(10, 'AGRALE', '\d{4}.*|MASCA', 'CAMINHAO'),
(10, 'SUZUKI', 'JIMNY|G\.VITARA|GVITARA|VITARA|SAMURAI|GRAND', 'UTILITARIO'),
(10, 'SUZUKI', 'SX4|SWIFT|SCROSS|BALENO|IGNIS', 'AUTOMOVEL'),
(20, 'BMW', '[GFRSKC]\d{2,4}.*|F|HP\d.*', 'MOTOCICLETA'),

-- ===== pesados
(10, 'SCANIA', 'P|P\d{3}|L\d{3}S?|L111S|LK\d.*', 'CAMINHAO'),
(20, 'SCANIA', 'T11\d|T12\d|R\d*|G\d*|R\d{3}.*|S\d{3}', 'CAMINHAO TRATOR'),
(10, 'SCANIA', 'K\d{3}.*|F\d{3}.*|BR116|S112', 'ONIBUS'),
(10, 'VOLVO', 'VM|VM\d.*|FL|FL\d.*|VMR', 'CAMINHAO'),
(10, 'VOLVO', 'B\d+.*', 'ONIBUS'),
(20, 'VOLVO', '(XC|EX|EC|V|S|C)\d{2}.*', 'AUTOMOVEL'),
(10, 'DAF', 'CF|LF', 'CAMINHAO'),
(10, 'IVECO', 'DAILY|DAILY35S14|DAILY3510|DAILY35S|DAILY35C', 'CAMINHONETE'),
(10, 'IVECO', 'STRALIS|STRALISHD|STRALIHD|S-WAY|HI-WAY|EUROTECH|EUROSTAR', 'CAMINHAO TRATOR'),
(10, 'IVECO', 'CITYCLASS', 'MICRO-ONIBUS'),
(10, 'IVECO', 'BUS', 'ONIBUS'),
(10, 'IVECOFIAT', 'DAILY3510|DAILY', 'CAMINHONETE'),
(10, 'MAN', 'TGS|TGM|TGL', 'CAMINHAO'),

-- ===== leves com tipo diferente do padrão da marca
(10, 'HYUNDAI', 'HR', 'CAMINHONETE'),
(10, 'HYUNDAI', 'HD|HD\d+', 'CAMINHAO'),
(10, 'HYUNDAI', 'H100|H1|STAREX', 'CAMIONETA'),
(10, 'KIA', 'BESTA|CARNIVAL_VAN', 'CAMIONETA'),
(10, 'KIA', 'UK2500|K2500|K2700|K3000|BONGO|UK2550', 'CAMINHONETE'),
(10, 'TOYOTA', 'HILUX|HILUXCS|HILUXCD|TACOMA', 'CAMINHONETE'),
(10, 'TOYOTA', 'HILUXSW4|SW4|BANDEIRANTE|BAND\.|BAND|LAND|FJ|4RUNNER', 'UTILITARIO'),
(10, 'MITSUBISHI', 'L200|TRITON', 'CAMINHONETE'),
(10, 'MITSUBISHI', 'PAJERO', 'UTILITARIO'),
(10, 'MITSUBISHI', 'L300', 'CAMIONETA'),
(10, 'NISSAN', 'FRONTIER|NAVARA', 'CAMINHONETE'),
(10, 'NISSAN', 'PATHFINDER|XTERRA', 'UTILITARIO'),
(10, 'RENAULT', 'OROCH|KGOO|KANGOO|NIAGARA', 'CAMINHONETE'),
(10, 'RENAULT', 'MASTER|MASTER11M3|M|TRAFIC', 'CAMIONETA'),
(10, 'PEUGEOT', 'EXPERT|PARTNER|PART|PARTRAPID|HOGGAR|LANDTREK', 'CAMINHONETE'),
(10, 'PEUGEOT', 'BOXER', 'CAMIONETA'),
(10, 'CITROEN', 'JUMPY|BERLINGO', 'CAMINHONETE'),
(10, 'CITROEN', 'JUMPER', 'CAMIONETA'),
(10, 'JEEP', 'RENEGADE|COMPASS|COMMANDER|AVENGER', 'AUTOMOVEL'),
(10, 'DODGE', 'DAKOTA|RAM', 'CAMINHONETE'),
(10, 'GURGEL', 'BR|SUPERMINI|BR800', 'AUTOMOVEL'),
(10, 'LADA', 'NIVA', 'UTILITARIO'),
(10, 'SSANGYONG', 'ACTYON', 'CAMINHONETE'),
(10, 'GWM', 'POER', 'CAMINHONETE'),
(10, 'GWM', 'TANK', 'UTILITARIO'),
(10, 'HAFEI', 'MINIVAN', 'CAMIONETA');

-- ---------------------------------------------------------------- reclassificação
CREATE OR REPLACE PROCEDURE reclassificar()
LANGUAGE plpgsql AS $$
BEGIN
  TRUNCATE familia_tipo;
  INSERT INTO familia_tipo (marca, familia, tipo, regra_id)
  SELECT f.marca, f.familia, coalesce(r.tipo, 'NAO_CLASSIFICADO'), r.id
  FROM (SELECT DISTINCT marca, familia FROM frota) f
  LEFT JOIN LATERAL (
    SELECT rt.id, rt.tipo FROM regra_tipo rt
    WHERE f.marca   ~ ('^(' || rt.marca_re   || ')$')
      AND f.familia ~ ('^(' || rt.familia_re || ')$')
    ORDER BY rt.prioridade, rt.id
    LIMIT 1
  ) r ON true;
  ANALYZE familia_tipo;

  REFRESH MATERIALIZED VIEW mv_frota_modelo;
  REFRESH MATERIALIZED VIEW mv_frota_municipio_marca;
  REFRESH MATERIALIZED VIEW mv_frota_uf_familia_ano;
  REFRESH MATERIALIZED VIEW mv_frota_uf_modelo_ano;
  REFRESH MATERIALIZED VIEW mv_busca;  -- depois das duas de que ela deriva
  ANALYZE mv_frota_modelo;
  ANALYZE mv_frota_municipio_marca;
  ANALYZE mv_frota_uf_familia_ano;
  ANALYZE mv_frota_uf_modelo_ano;
  ANALYZE mv_busca;
END $$;

-- ---------------------------------------------------------------- frota com tipo
DROP MATERIALIZED VIEW IF EXISTS mv_busca;
DROP MATERIALIZED VIEW IF EXISTS mv_frota_uf_modelo_ano;
DROP MATERIALIZED VIEW IF EXISTS mv_frota_modelo;
DROP MATERIALIZED VIEW IF EXISTS mv_frota_municipio_marca;
DROP MATERIALIZED VIEW IF EXISTS mv_frota_uf_familia_ano;

CREATE OR REPLACE VIEW vw_frota AS
SELECT f.*, t.tipo, tv.grupo
FROM frota f
LEFT JOIN familia_tipo ft ON ft.marca = f.marca AND ft.familia = f.familia
CROSS JOIN LATERAL (SELECT CASE f.implemento WHEN 'REBOQUE' THEN 'REBOQUE'
                                             WHEN 'SEMIRREBOQUE' THEN 'SEMI-REBOQUE'
                                             ELSE coalesce(ft.tipo, 'NAO_CLASSIFICADO') END AS tipo) t
JOIN tipo_veiculo tv ON tv.tipo = t.tipo;

CREATE MATERIALIZED VIEW mv_frota_modelo AS
SELECT competencia, grupo, tipo, marca, familia, modelo, marca_modelo, importado, implemento,
       sum(quantidade)::bigint AS total
FROM vw_frota GROUP BY 1,2,3,4,5,6,7,8,9
WITH NO DATA;
CREATE INDEX mv_frota_modelo_idx       ON mv_frota_modelo (competencia, marca, familia);
CREATE INDEX mv_frota_modelo_grupo_idx ON mv_frota_modelo (competencia, grupo, tipo);

CREATE MATERIALIZED VIEW mv_frota_municipio_marca AS
SELECT competencia, uf_sigla, municipio, grupo, tipo, marca, sum(quantidade)::bigint AS total
FROM vw_frota GROUP BY 1,2,3,4,5,6
WITH NO DATA;
CREATE INDEX mv_frota_municipio_marca_idx ON mv_frota_municipio_marca (competencia, uf_sigla, municipio);

-- Base da API pública: cobre todos os filtros (UF, grupo, marca, família, ano) com ~660 mil linhas.
CREATE MATERIALIZED VIEW mv_frota_uf_familia_ano AS
SELECT competencia, uf_sigla, grupo, tipo, marca, familia, ano_fabricacao, sum(quantidade)::bigint AS total
FROM vw_frota GROUP BY 1,2,3,4,5,6,7
WITH NO DATA;
CREATE INDEX mv_frota_ufa_grupo_idx ON mv_frota_uf_familia_ano (competencia, grupo, marca, familia);
CREATE INDEX mv_frota_ufa_uf_idx    ON mv_frota_uf_familia_ano (competencia, uf_sigla, grupo);

-- Base do explorador (api.consulta): tudo menos município, ~1,4 milhão de linhas.
-- Cruza versão do modelo, ano, UF e origem sem tocar na tabela bruta.
CREATE MATERIALIZED VIEW mv_frota_uf_modelo_ano AS
SELECT competencia, uf_sigla, grupo, tipo, marca, familia, modelo, ano_fabricacao, importado,
       sum(quantidade)::bigint AS total
FROM vw_frota GROUP BY 1,2,3,4,5,6,7,8,9
WITH NO DATA;
CREATE INDEX mv_frota_uma_marca_idx ON mv_frota_uf_modelo_ano (competencia, marca, familia, modelo);
CREATE INDEX mv_frota_uma_uf_idx    ON mv_frota_uf_modelo_ano (competencia, uf_sigla);

-- Busca da caixa "pergunte" (api.sugestoes): marcas, famílias, versões e municípios da competência mais
-- recente, com o total para ordenar. `chave` é o valor que o filtro usa (partes separadas por "|").
CREATE MATERIALIZED VIEW mv_busca AS
WITH c AS (SELECT max(competencia) AS v FROM mv_frota_modelo)
SELECT 'marca'::text AS campo, m.marca AS chave, m.marca AS rotulo, m.marca, NULL::text AS uf_sigla, sum(m.total)::bigint AS total
FROM mv_frota_modelo m, c WHERE m.competencia = c.v GROUP BY m.marca
UNION ALL
SELECT 'familia', m.marca || '|' || m.familia, m.familia, m.marca, NULL, sum(m.total)::bigint
FROM mv_frota_modelo m, c WHERE m.competencia = c.v AND m.familia <> '' GROUP BY m.marca, m.familia
UNION ALL
SELECT 'modelo', m.marca || '|' || m.familia || '|' || m.modelo, m.modelo, m.marca, NULL, sum(m.total)::bigint
FROM mv_frota_modelo m, c WHERE m.competencia = c.v GROUP BY m.marca, m.familia, m.modelo
UNION ALL
SELECT 'municipio', m.uf_sigla || '|' || m.municipio, m.municipio, NULL, m.uf_sigla::text, sum(m.total)::bigint
FROM mv_frota_municipio_marca m, c WHERE m.competencia = c.v GROUP BY m.uf_sigla, m.municipio
WITH NO DATA;
CREATE INDEX mv_busca_rotulo_idx ON mv_busca USING gin (rotulo gin_trgm_ops);
CREATE INDEX mv_busca_campo_idx  ON mv_busca (campo, marca, uf_sigla);

CALL reclassificar();

SELECT grupo, tipo, sum(total) AS veiculos FROM mv_frota_modelo GROUP BY 1,2 ORDER BY 1, 3 DESC;

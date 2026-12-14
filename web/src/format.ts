const inteiro = new Intl.NumberFormat('pt-BR')
const compacto = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })

const decimal1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export const fmt = (n: number) => inteiro.format(n)
export const fmtCompacto = (n: number) => compacto.format(n)
export const fmtPct = (n: number) => pct.format(n)
/** Participação que nunca vira "0%" quando há algo: 0,03% vira "menos de 0,1%". */
export const fmtParte = (n: number) => (n > 0 && n < 0.001 ? 'menos de 0,1%' : pct.format(n))
export const fmtAnos = (n: number) => `${decimal1.format(n)} anos`

/** "1.234.567" vira "1,2 mi" só acima de 10 mil; abaixo disso o número inteiro lê melhor. */
export const fmtCurto = (n: number) =>
  n >= 1e9 ? `${decimal1.format(n / 1e9)} bi` : n >= 1e6 ? `${decimal1.format(n / 1e6)} mi` : n >= 1e4 ? `${decimal1.format(n / 1e3)} mil` : fmt(n)

/** "SAO PAULO" -> "Sao Paulo". Os nomes vêm sem acento da fonte. */
export const tituloCaso = (s: string | null | undefined) =>
  (s ?? '').toLowerCase().replace(/(^|[\s\-/])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase())

export const GRUPOS: Record<string, string> = {
  CARRO: 'Carros',
  MOTO: 'Motos',
  PESADO: 'Caminhões e ônibus',
  IMPLEMENTO: 'Reboques',
  OUTROS: 'Outros',
  NAO_CLASSIFICADO: 'Não classificado',
}

export const TIPOS: Record<string, string> = {
  AUTOMOVEL: 'Automóvel', CAMINHONETE: 'Caminhonete', CAMIONETA: 'Camioneta', UTILITARIO: 'Utilitário',
  MOTOCICLETA: 'Motocicleta', MOTONETA: 'Motoneta', CICLOMOTOR: 'Ciclomotor', TRICICLO: 'Triciclo',
  QUADRICICLO: 'Quadriciclo', 'SIDE-CAR': 'Side-car', CAMINHAO: 'Caminhão', 'CAMINHAO TRATOR': 'Cavalo mecânico',
  ONIBUS: 'Ônibus', 'MICRO-ONIBUS': 'Micro-ônibus', REBOQUE: 'Reboque', 'SEMI-REBOQUE': 'Semirreboque',
  'TRATOR RODAS': 'Trator', OUTROS: 'Outros', NAO_CLASSIFICADO: 'Não classificado',
}

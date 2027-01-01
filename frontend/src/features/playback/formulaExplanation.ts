import type { AIEvidence } from './aiVisualization'

export interface FormulaDefinition {
  name: string
  expression: string
  explanation: string
  symbols: { symbol: string; meaning: string }[]
  basis: 'source' | 'background'
  evidence: AIEvidence[]
  latex?: string | null
}

function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= limit
    && !/[<>`\u0000]/.test(value) && !/https?:\/\//i.test(value)
}

export function validFormula(value: unknown): value is FormulaDefinition {
  if (!value || typeof value !== 'object') return false
  const f = value as Partial<FormulaDefinition>
  return validText(f.name, 120) && validText(f.expression, 300) && validText(f.explanation, 1000)
    && (f.latex == null || f.latex === '' || validText(f.latex, 600))
    && (f.basis === 'source' || f.basis === 'background')
    && Array.isArray(f.symbols) && f.symbols.length >= 1 && f.symbols.length <= 8
    && f.symbols.every((s) => s && validText(s.symbol, 60) && validText(s.meaning, 240))
    && Array.isArray(f.evidence) && f.evidence.length >= 1 && f.evidence.length <= 5
    && f.evidence.every((e) => e && (e.source === 'transcript' || e.source === 'slide')
      && typeof e.segment_id === 'string' && Number.isInteger(e.slide_number)
      && ['direct', 'interpretation', 'ambiguous'].includes(e.basis))
}

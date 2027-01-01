export type PlotOperation = 'linear' | 'square' | 'sigmoid' | 'relu' | 'tanh' | 'exp'

export interface PlotDefinition {
  name: string
  expression: string
  operation: PlotOperation
  a: number
  b: number
  x_min: number
  x_max: number
  y_min: number
  y_max: number
  x_label: string
  y_label: string
  evidence: { source: 'transcript' | 'slide'; segment_id: string; slide_number: number; basis: 'direct' | 'interpretation' | 'ambiguous' }[]
}

export function validPlot(value: unknown): value is PlotDefinition {
  if (!value || typeof value !== 'object') return false
  const p = value as PlotDefinition
  const numbers = [p.a, p.b, p.x_min, p.x_max, p.y_min, p.y_max]
  const expression = typeof p.expression === 'string' ? p.expression : ''
  return typeof p.name === 'string' && !!p.name.trim() && p.name.length <= 120
    && typeof p.expression === 'string' && !!p.expression.trim() && p.expression.length <= 200
    && /^[a-zA-Z0-9 .,+*/()^=−-]+$/.test(expression)
    && (expression.match(/[a-zA-Z]+/g) ?? []).every((word) => ['x', 'y', 'f', 'e', 'exp', 'sigmoid', 'relu', 'tanh'].includes(word.toLowerCase()))
    && typeof p.x_label === 'string' && p.x_label.length <= 60
    && typeof p.y_label === 'string' && p.y_label.length <= 60
    && Array.isArray(p.evidence) && p.evidence.length >= 1 && p.evidence.length <= 5
    && p.evidence.every((e) => e && ['transcript', 'slide'].includes(e.source)
      && typeof e.segment_id === 'string' && Number.isInteger(e.slide_number)
      && ['direct', 'interpretation', 'ambiguous'].includes(e.basis))
    && ['linear', 'square', 'sigmoid', 'relu', 'tanh', 'exp'].includes(p.operation)
    && numbers.every((n) => Number.isFinite(n) && Math.abs(n) <= 100)
    && p.x_max - p.x_min >= 0.000001 && p.y_max - p.y_min >= 0.000001
    && (p.operation !== 'exp' || Math.max(p.a * p.x_min + p.b, p.a * p.x_max + p.b) <= 20)
}

export function samplePlot(p: PlotDefinition): { x: number; y: number }[] {
  if (!validPlot(p)) return []
  return Array.from({ length: 201 }, (_, i) => {
    const x = p.x_min + (p.x_max - p.x_min) * i / 200
    const z = p.a * x + p.b
    const y = p.operation === 'square' ? z * z : p.operation === 'sigmoid' ? 1 / (1 + Math.exp(-z))
      : p.operation === 'relu' ? Math.max(0, z) : p.operation === 'tanh' ? Math.tanh(z)
        : p.operation === 'exp' ? Math.exp(z) : z
    return { x, y }
  })
}

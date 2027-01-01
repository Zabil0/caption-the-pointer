import { describe, expect, it } from 'vitest'
import { validFormula } from './formulaExplanation'
import { readVisualizationContent, validVisualization } from './studyArtifactModel'
import { readAIGeneration, toVisualization } from './aiVisualization'

const formula = {
  name: 'Mean squared error', expression: 'MSE = (1/n) Σ (yᵢ − ŷᵢ)²',
  explanation: 'Average squared prediction error.', basis: 'background' as const,
  symbols: [{ symbol: 'n', meaning: 'Number of observations' }],
  evidence: [{ source: 'transcript' as const, segment_id: 'segment', slide_number: 0, basis: 'direct' as const }],
}

describe('formula explanations', () => {
  it('round trips a background formula without treating it as source text', () => {
    const draft = { title: 'MSE', central_idea: 'Prediction error', formula, uncertainty: [] }
    const content = toVisualization(draft, 'formula_explanation')
    expect(validVisualization(content)).toBe(true)
    expect(readVisualizationContent({ ...content })?.formula?.basis).toBe('background')
    expect(readAIGeneration({ model: 'Gemini', context: 'transcript-only', originalDraft: draft })).toBeDefined()
  })
  it('rejects unsafe or incomplete formula content', () => {
    expect(validFormula({ ...formula, expression: '<script>' })).toBe(false)
    expect(validFormula({ ...formula, symbols: [] })).toBe(false)
    expect(validFormula({ ...formula, evidence: [] })).toBe(false)
  })
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { samplePlot, validPlot, type PlotDefinition } from './functionPlot'
import { FunctionPlotView } from './FunctionPlotView'
import { readVisualizationContent, validVisualization } from './studyArtifactModel'
import { readAIGeneration, toVisualization } from './aiVisualization'

const plot: PlotDefinition = {
  name: 'Sigmoid', expression: '1 / (1 + exp(-x))', operation: 'sigmoid',
  a: 1, b: 0, x_min: -5, x_max: 5, y_min: 0, y_max: 1, x_label: 'x', y_label: 'y',
  evidence: [{ source: 'transcript', segment_id: 'segment', slide_number: 0, basis: 'direct' }],
}

describe('function plots', () => {
  it('samples the allowlisted function deterministically', () => {
    const points = samplePlot(plot)
    expect(points).toHaveLength(201)
    expect(points[0].x).toBe(-5)
    expect(points[100]).toEqual({ x: 0, y: 0.5 })
    expect(points[200].x).toBe(5)
    expect(samplePlot({ ...plot, operation: 'square', a: 2, b: 1 })[100].y).toBe(1)
  })

  it('rejects code, nonfinite values, excessive ranges and missing evidence', () => {
    for (const patch of [{ operation: 'eval' }, { a: Infinity }, { x_max: 1000 },
      { y_max: 0 }, { operation: 'exp', a: 100 }, { evidence: [] }]) {
      expect(validPlot({ ...plot, ...patch })).toBe(false)
    }
    expect(samplePlot({ ...plot, a: NaN })).toEqual([])
  })

  it('preserves plot provenance through conversion and renders accessible SVG', () => {
    const draft = { title: 'Sigmoid', central_idea: 'Activation', plot, uncertainty: [] }
    const content = toVisualization(draft, 'function_plot')
    expect(validVisualization(content)).toBe(true)
    expect(readVisualizationContent({ ...content })).toEqual(content)
    expect(readAIGeneration({ model: 'gpt-5.4-mini', context: 'transcript-only', originalDraft: draft })).toBeTruthy()
    const markup = renderToStaticMarkup(createElement(FunctionPlotView, { plot }))
    expect(markup).toContain('role="img"')
    expect(markup).toContain('polyline')
    expect(markup).toContain('Sigmoid')
  })

  it('retains the concept map type when converting a generated graph', () => {
    const content = toVisualization({ title: 'Map', central_idea: 'Idea', uncertainty: [],
      nodes: [{ id: 'a', label: 'Input', description: '', evidence: [] }],
      connections: [] }, 'concept_map')
    expect(content.visualType).toBe('concept_map')
  })
})

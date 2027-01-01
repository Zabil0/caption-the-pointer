import { describe, expect, it } from 'vitest'
import type { TranscriptSegment } from '../../types/contracts'
import { buildGenerationInput, getAdjacentSources, readAIGeneration, toVisualization, type AIFlowchart } from './aiVisualization'

const segments: TranscriptSegment[] = Array.from({ length: 5 }, (_, index) => ({
  id: `s${index}`, lectureId: 'lecture', recordingId: 'recording',
  startTime: index, endTime: index + 1, text: `Corrected ${index}`, originalText: 'Original',
}))

describe('AI visualization context', () => {
  it('limits optional context to immediate neighbors', () => {
    expect(getAdjacentSources(segments, 's2').map((item) => item.id)).toEqual(['s1', 's2', 's3'])
    expect(getAdjacentSources(segments, 's0').map((item) => item.id)).toEqual(['s0', 's1'])
    expect(getAdjacentSources(segments, 'missing')).toEqual([])
  })

  it('sends only corrected text and the selected slide context', () => {
    const input = buildGenerationInput(segments[2], [segments[2]], 'a'.repeat(64), 3, 'png')
    expect(input).toEqual({ selectedSegmentId: 's2', sources: [{ segmentId: 's2', text: 'Corrected 2' }],
      pdfSha256: 'a'.repeat(64), slideNumber: 3, slidePng: 'png', consent: true })
    expect(buildGenerationInput(segments[2], [segments[2]], 'a'.repeat(64), null, null).slidePng).toBeNull()
  })

  it('converts nodes and edges without losing original evidence metadata', () => {
    const draft: AIFlowchart = { title: 'Flow', central_idea: 'Idea', uncertainty: [],
      nodes: [{ id: 'a', label: 'Input', description: '', evidence: [] }, { id: 'b', label: 'Output', description: '', evidence: [] }],
      connections: [{ source: 'a', target: 'b', label: 'feeds', evidence: [] }] }
    expect(toVisualization(draft).connections[0]).toMatchObject({ fromNodeId: 'a', toNodeId: 'b', label: 'feeds' })
    const metadata = { model: 'gpt-5.4-mini', context: 'slide-image', originalDraft: draft }
    expect(readAIGeneration(metadata)).toEqual(metadata)
    expect(readAIGeneration(null)).toBeUndefined()
    expect(readAIGeneration({ ...metadata, originalDraft: { nodes: [] } })).toBeUndefined()
  })
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { StudyArtifact, TranscriptSegment } from '../../types/contracts'
import { PlayerVisualizationPanel } from './PlayerVisualizationPanel'
import { getPlayerVisualizations, visualizationStatusLabel } from './playerVisualizations'

const segments: TranscriptSegment[] = [
  { id: 's1', lectureId: 'l', recordingId: 'r', startTime: 1, endTime: 4, text: 'Input and output.' },
  { id: 's2', lectureId: 'l', recordingId: 'r', startTime: 5, endTime: 8, text: 'Hidden layers.' },
  { id: 's3', lectureId: 'l', recordingId: 'r', startTime: 9, endTime: 10, text: 'No visual.' },
]
const artifact: StudyArtifact = {
  id: 'a', lectureId: 'l', recordingId: 'r', schemaVersion: 1, artifactType: 'visual_explanation',
  title: 'Network flow', revision: 1, status: 'draft', savedStatus: 'draft', createdAt: '', updatedAt: '',
  transcriptSegmentIds: ['s1'], transcriptSnapshots: [{ segmentId: 's1', text: 'Input and output.' }],
  pdfSha256: 'hash', slideNumbers: [3], sourceTextExcerpts: [],
  sourceIntegrity: { pdfRevision: 'verified', transcript: 'verified' },
  content: { visualType: 'flowchart', nodes: [{ id: 'n', label: 'Input' }], connections: [] },
}
const other: StudyArtifact = { ...artifact, id: 'b', title: 'Hidden layers', transcriptSegmentIds: ['s2'], transcriptSnapshots: [{ segmentId: 's2', text: 'Hidden layers.' }] }
function select(artifacts = [artifact, other], segment: TranscriptSegment | null = segments[0], pdfAvailable = true) {
  return getPlayerVisualizations({ artifacts, lectureId: 'l', recordingId: 'r', segment, segments, pinnedPdfSha256: 'hash', pdfAvailable })
}
function panel(segment: TranscriptSegment | null, visuals = select()) {
  return renderToStaticMarkup(createElement(PlayerVisualizationPanel, { segment, visuals, loading: false, error: '', onRetry: vi.fn(), onSelectSegment: vi.fn() }))
}

describe('in-player visual explanations', () => {
  it('only shows the selected segment and changes with the active segment', () => {
    expect(select().map((item) => item.artifact.id)).toEqual(['a'])
    expect(select([artifact, other], segments[1]).map((item) => item.artifact.id)).toEqual(['b'])
    expect(select([artifact, other], segments[2])).toEqual([])
    expect(select([artifact, other], null)).toEqual([])
    expect(panel(segments[2], [])).toContain('No visual explanation is linked')
  })

  it('rejects other lectures, recordings, types and unrelated segments', () => {
    expect(select([{ ...artifact, lectureId: 'other' }, { ...artifact, recordingId: 'other' }, { ...artifact, artifactType: 'study_note' }, other])).toEqual([])
  })

  it('offers multiple explanations and distinguishes draft from human review', () => {
    const reviewed = { ...artifact, id: 'reviewed', title: 'Reviewed flow', status: 'reviewed' as const }
    const visuals = select([artifact, reviewed])
    expect(visualizationStatusLabel(artifact)).toBe('Draft')
    expect(visualizationStatusLabel(reviewed)).toBe('Human reviewed')
    expect(visualizationStatusLabel(reviewed, true)).toBe('Previously human reviewed')
    const markup = panel(segments[0], visuals)
    expect(markup).toContain('Explanation for this segment')
    expect(markup).toContain('Reviewed flow')
    expect(markup).toContain('Saved transcript source')
    expect(markup).toContain('Flowchart visualization')
  })

  it('warns about changed text and hides visuals when the PDF or transcript is unavailable', () => {
    const changed = select([{ ...artifact, sourceIntegrity: { pdfRevision: 'verified', transcript: 'changed' } }])[0]
    expect(changed.canShow).toBe(true)
    expect(changed.warnings.join(' ')).toContain('transcript has changed')
    expect(panel(segments[0], [changed])).toContain('transcript has changed')
    const unavailable = select([artifact], segments[0], false)[0]
    expect(unavailable.canShow).toBe(false)
    expect(panel(segments[0], [unavailable])).not.toContain('Flowchart visualization')
    expect(select([{ ...artifact, pdfSha256: 'other' }])[0].canShow).toBe(false)
    expect(select([{ ...artifact, sourceIntegrity: { pdfRevision: 'verified', transcript: 'missing' } }])[0].canShow).toBe(false)
  })

  it('checks local snapshot changes and handles unsupported content', () => {
    const changed = { ...artifact, transcriptSnapshots: [{ segmentId: 's1', text: 'Old text.' }] }
    expect(select([changed])[0].warnings.join(' ')).toContain('transcript has changed')
    expect(select([{ ...artifact, content: {} }])[0].canShow).toBe(false)
    expect(select([{ ...artifact, content: { visualType: 'flowchart', nodes: [{ id: 'n', label: 'Long label '.repeat(8) }], connections: [] } }])[0].canShow).toBe(true)
  })

  it('renders loading, failure and retry controls without exposing an unrelated visual', () => {
    const props = { segment: segments[0], visuals: [], onRetry: vi.fn(), onSelectSegment: vi.fn() }
    expect(renderToStaticMarkup(createElement(PlayerVisualizationPanel, { ...props, loading: true, error: '' }))).toContain('Loading visual explanations')
    const error = renderToStaticMarkup(createElement(PlayerVisualizationPanel, { ...props, loading: false, error: 'Offline' }))
    expect(error).toContain('role="alert"')
    expect(error).toContain('Retry')
  })
})

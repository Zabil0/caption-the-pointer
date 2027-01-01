import type { StudyArtifact, TranscriptSegment } from '../../types/contracts'
import { readVisualizationContent, validVisualization, type VisualizationContent } from './studyArtifactModel'

export interface PlayerVisualization {
  artifact: StudyArtifact
  content: VisualizationContent | null
  snapshot: string | null
  warnings: string[]
  canShow: boolean
}

export function getPlayerVisualizations({ artifacts, lectureId, recordingId, segment, segments, pinnedPdfSha256, pdfAvailable }: {
  artifacts: StudyArtifact[]
  lectureId: string
  recordingId: string
  segment: TranscriptSegment | null
  segments: TranscriptSegment[]
  pinnedPdfSha256: string | null
  pdfAvailable: boolean
}): PlayerVisualization[] {
  if (!segment) return []
  return artifacts.filter((artifact) => artifact.lectureId === lectureId
    && artifact.artifactType === 'visual_explanation'
    && (!artifact.recordingId || artifact.recordingId === recordingId)
    && artifact.transcriptSegmentIds.includes(segment.id)).map((artifact) => {
    const warnings: string[] = []
    const snapshot = artifact.transcriptSnapshots.find((item) => item.segmentId === segment.id)?.text ?? null
    const pdfMatches = !!pinnedPdfSha256 && artifact.pdfSha256 === pinnedPdfSha256
    const pdfVerified = pdfAvailable && pdfMatches && artifact.sourceIntegrity.pdfRevision === 'verified'
    if (!pdfMatches) warnings.push('This explanation references a different or unverified PDF revision. The current slide has not been substituted.')
    else if (!pdfVerified) warnings.push('The referenced PDF revision is unavailable or cannot be verified.')
    const missing = !snapshot || artifact.sourceIntegrity.transcript === 'missing'
      || artifact.transcriptSegmentIds.some((id) => !segments.some((item) => item.id === id))
    const changed = artifact.sourceIntegrity.transcript === 'changed'
      || artifact.transcriptSnapshots.some((item) => segments.some((current) => current.id === item.segmentId && current.text !== item.text))
    if (missing) warnings.push('A referenced transcript segment is unavailable. The saved source snapshot may be incomplete.')
    else if (changed) warnings.push('The corrected transcript has changed since this explanation was saved. Compare it with the saved snapshot.')
    if (artifact.status === 'unavailable') warnings.push('This explanation is marked unavailable.')
    const parsed = readVisualizationContent(artifact.content)
    const content = parsed && isRenderableVisualization(parsed) ? parsed : null
    if (!content) warnings.push('This visualization format cannot be displayed in the player.')
    return { artifact, content, snapshot, warnings, canShow: pdfVerified && !missing && artifact.status !== 'unavailable' && !!content }
  })
}

function isRenderableVisualization(content: VisualizationContent): boolean {
  if (content.visualType === 'function_plot' || content.visualType === 'formula_explanation') return validVisualization(content)
  const ids = new Set(content.nodes.map((node) => node.id))
  return content.nodes.length >= (content.visualType === 'concept_map' ? 2 : 1)
    && content.nodes.length <= 10 && ids.size === content.nodes.length
    && content.nodes.every((node) => !!node.label.trim() && node.label.length <= 120)
    && content.connections.length <= 16
    && (content.visualType !== 'concept_map' || content.connections.length > 0)
    && content.connections.every((edge) => ids.has(edge.fromNodeId) && ids.has(edge.toNodeId)
      && edge.fromNodeId !== edge.toNodeId
      && (content.visualType === 'flowchart' || !!edge.label.trim()) && edge.label.length <= 80)
}

export function visualizationStatusLabel(artifact: StudyArtifact, hasWarnings = false): string {
  return artifact.status === 'reviewed' ? (hasWarnings ? 'Previously human reviewed' : 'Human reviewed') : artifact.status === 'unavailable' ? 'Unavailable' : 'Draft'
}

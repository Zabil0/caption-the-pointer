import type { TranscriptSegment } from '../../types/contracts'
import type { VisualizationContent, VisualizationKind } from './studyArtifactModel'
import { validPlot, type PlotDefinition } from './functionPlot'
import { validFormula, type FormulaDefinition } from './formulaExplanation'

export interface AIEvidence {
  source: 'transcript' | 'slide'
  segment_id: string
  slide_number: number
  basis: 'direct' | 'interpretation' | 'ambiguous'
}

export interface AIFlowchart {
  title: string
  central_idea: string
  nodes: { id: string; label: string; description: string; evidence: AIEvidence[] }[]
  connections: { source: string; target: string; label: string; evidence: AIEvidence[] }[]
  uncertainty: string[]
}

export interface AIPlotDraft {
  title: string
  central_idea: string
  plot: PlotDefinition | null
  uncertainty: string[]
}

export interface AIFormulaDraft {
  title: string
  central_idea: string
  formula: FormulaDefinition | null
  uncertainty: string[]
}

export type AIDraft = AIFlowchart | AIPlotDraft | AIFormulaDraft

export interface AIGeneration {
  model: string
  context: 'slide-image' | 'transcript-only'
  originalDraft: AIDraft
}

export interface GenerationResult {
  model: string
  context: AIGeneration['context']
  visualType?: VisualizationKind
  draft: AIDraft
}

export interface GenerationInput {
  visualType?: VisualizationKind
  formulaTopic?: string
  selectedSegmentId: string
  sources: { segmentId: string; text: string }[]
  pdfSha256: string
  slideNumber: number | null
  slidePng: string | null
  consent: true
}

export function getAdjacentSources(segments: TranscriptSegment[], selectedId: string): TranscriptSegment[] {
  const index = segments.findIndex((segment) => segment.id === selectedId)
  return index < 0 ? [] : segments.slice(Math.max(0, index - 1), index + 2)
}

export function buildGenerationInput(
  selected: TranscriptSegment, sources: TranscriptSegment[], hash: string, slide: number | null, image: string | null,
): GenerationInput {
  return {
    selectedSegmentId: selected.id, sources: sources.map(({ id, text }) => ({ segmentId: id, text })),
    pdfSha256: hash, slideNumber: image ? slide : null, slidePng: slide ? image : null, consent: true,
  }
}

export function toVisualization(draft: AIDraft, type: VisualizationKind = 'flowchart'): VisualizationContent {
  if ('formula' in draft) {
    if (!draft.formula) throw new Error('No reliable formula was identified.')
    return { visualType: 'formula_explanation', formula: draft.formula, nodes: [], connections: [] }
  }
  if ('plot' in draft) {
    if (!draft.plot) throw new Error('The source does not define a supported plot.')
    return { visualType: 'function_plot', plot: draft.plot, nodes: [], connections: [] }
  }
  return {
    visualType: type === 'concept_map' ? 'concept_map' : 'flowchart',
    nodes: draft.nodes.map(({ id, label }) => ({ id, label })),
    connections: draft.connections.map((edge, index) => ({
      id: `ai-edge-${index + 1}`, fromNodeId: edge.source, toNodeId: edge.target, label: edge.label,
    })),
  }
}

export function readAIGeneration(value: unknown): AIGeneration | undefined {
  if (!value || typeof value !== 'object' || !('model' in value) || typeof value.model !== 'string'
    || !('context' in value) || (value.context !== 'slide-image' && value.context !== 'transcript-only')
    || !('originalDraft' in value) || !value.originalDraft || typeof value.originalDraft !== 'object') return undefined
  const draft = value.originalDraft
  if (!('title' in draft) || typeof draft.title !== 'string'
    || !('central_idea' in draft) || typeof draft.central_idea !== 'string'
    || !('uncertainty' in draft) || !Array.isArray(draft.uncertainty)
    || !draft.uncertainty.every((note: unknown) => typeof note === 'string')) return undefined
  if ('formula' in draft) return validFormula(draft.formula) ? value as AIGeneration : undefined
  if ('plot' in draft) return validPlot(draft.plot) ? value as AIGeneration : undefined
  if (!('nodes' in draft) || !Array.isArray(draft.nodes) || !draft.nodes.every(isDraftNode)
    || !('connections' in draft) || !Array.isArray(draft.connections) || !draft.connections.every(isDraftConnection)
  ) return undefined
  return value as AIGeneration
}

function isEvidence(value: unknown): value is AIEvidence {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<AIEvidence>
  return (item.source === 'transcript' || item.source === 'slide') && typeof item.segment_id === 'string'
    && typeof item.slide_number === 'number' && ['direct', 'interpretation', 'ambiguous'].includes(item.basis ?? '')
}

function isDraftNode(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const node = value as Partial<AIFlowchart['nodes'][number]>
  return typeof node.id === 'string' && typeof node.label === 'string' && typeof node.description === 'string'
    && Array.isArray(node.evidence) && node.evidence.every(isEvidence)
}

function isDraftConnection(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const edge = value as Partial<AIFlowchart['connections'][number]>
  return typeof edge.source === 'string' && typeof edge.target === 'string' && typeof edge.label === 'string'
    && Array.isArray(edge.evidence) && edge.evidence.every(isEvidence)
}

export async function renderPinnedSlide(url: string, pageNumber: number, signal: AbortSignal): Promise<string> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument(url)
  const abort = () => { void task.destroy() }
  signal.addEventListener('abort', abort, { once: true })
  try {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    const pdf = await task.promise
    if (pageNumber < 1 || pageNumber > pdf.numPages) throw new Error('The recorded slide is outside this PDF.')
    const page = await pdf.getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(1.5, 1200 / Math.max(base.width, base.height)) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The slide could not be rendered.')
    await page.render({ canvasContext: context, viewport }).promise
    const image = canvas.toDataURL('image/png')
    if (image.length > 2_800_000) throw new Error('The slide image exceeds the sharing limit.')
    return image.slice('data:image/png;base64,'.length)
  } finally {
    signal.removeEventListener('abort', abort)
    await task.destroy().catch(() => undefined)
  }
}

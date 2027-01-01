import { useEffect, useMemo, useRef, useState } from 'react'
import { generateVisualization, getVisualizationGenerationStatus } from '../../services/api'
import type { TranscriptSegment } from '../../types/contracts'
import { buildGenerationInput, getAdjacentSources, renderPinnedSlide, type AIGeneration, type GenerationResult } from './aiVisualization'
import type { VisualizationKind } from './studyArtifactModel'

interface Props {
  lectureId: string
  recordingId: string
  pdfSha256: string
  pdfUrl: string
  slideNumber: number | null
  selected: TranscriptSegment
  segments: TranscriptSegment[]
  onClose: () => void
  onGenerated: (result: GenerationResult, sources: TranscriptSegment[], slide: number | null) => void
}

export function AIGenerationDialog(props: Props) {
  const { lectureId, recordingId, pdfSha256, pdfUrl, slideNumber, selected, segments, onClose, onGenerated } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [model, setModel] = useState('Gemini')
  const [kind, setKind] = useState<VisualizationKind>('flowchart')
  const [formulaTopic, setFormulaTopic] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [imageError, setImageError] = useState('')
  const [textOnly, setTextOnly] = useState(!slideNumber)
  const [neighbors, setNeighbors] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sources = useMemo(() => neighbors ? getAdjacentSources(segments, selected.id) : [selected], [neighbors, segments, selected])

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    let active = true
    void getVisualizationGenerationStatus().then((status) => {
      if (active) { setConfigured(status.configured); setModel(status.model) }
    }).catch(() => { if (active) setError('Could not check the backend configuration.') })
    return () => { active = false; activeRequest.current?.abort(); element?.close() }
  }, [])

  useEffect(() => {
    if (!slideNumber) return
    const controller = new AbortController()
    void renderPinnedSlide(pdfUrl, slideNumber, controller.signal).then((png) => {
      if (!controller.signal.aborted) setImage(png)
    }).catch(() => {
      if (!controller.signal.aborted) setImageError('The pinned slide could not be rendered. You can choose transcript-only context.')
    })
    return () => controller.abort()
  }, [pdfUrl, slideNumber])

  function close() {
    activeRequest.current?.abort()
    onClose()
  }

  async function generate() {
    if (!configured || busy || (!textOnly && !image)) return
    const controller = new AbortController()
    activeRequest.current = controller
    setBusy(true)
    setError('')
    try {
      const input = { ...buildGenerationInput(selected, sources, pdfSha256, textOnly ? null : slideNumber, textOnly ? null : image), visualType: kind,
        ...(kind === 'formula_explanation' && formulaTopic.trim() ? { formulaTopic: formulaTopic.trim() } : {}) }
      const result = await generateVisualization(lectureId, recordingId, input, controller.signal)
      if (!controller.signal.aborted) onGenerated(result, sources, textOnly ? null : slideNumber)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Generation failed. Your manual editor is unchanged.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <dialog ref={dialog} className="ai-generation-dialog" aria-labelledby="ai-generation-heading"
    onCancel={(event) => { event.preventDefault(); close() }}>
    <h3 id="ai-generation-heading">Share selected context with Gemini?</h3>
    <p>Generate a draft using {model}. The selected text and context below, including an optional slide image, are sent to Google’s Gemini API. Audio and the full PDF stay local. Google’s data terms apply.</p>
    <label className="ai-option">Visualization type
      <select value={kind} disabled={busy} onChange={(event) => setKind(event.target.value as VisualizationKind)}>
        <option value="flowchart">Flowchart</option>
        <option value="concept_map">Concept map</option>
        <option value="function_plot">Function plot</option>
        <option value="formula_explanation">Formula explanation</option>
      </select>
    </label>
    {kind === 'formula_explanation' && <label className="study-artifact-title-field">Formula topic (optional)
      <input value={formulaTopic} maxLength={120} disabled={busy} placeholder="For example, MSE or R²"
        onChange={(event) => setFormulaTopic(event.target.value)} />
    </label>}
    <label className="ai-option"><input type="checkbox" checked={neighbors} disabled={busy} onChange={(event) => setNeighbors(event.target.checked)} /> Include adjacent transcript segments</label>
    <ul className="ai-source-list">{sources.map((segment) => <li key={segment.id}>
      <strong>{segment.id === selected.id ? 'Selected segment' : 'Adjacent segment'} · {segment.startTime.toFixed(1)}–{segment.endTime.toFixed(1)} s</strong>
      <span>{segment.text}</span>
    </li>)}</ul>
    {slideNumber ? <label className="ai-option"><input type="checkbox" checked={textOnly} disabled={busy} onChange={(event) => setTextOnly(event.target.checked)} /> Use transcript only, without the slide</label>
      : <p role="status">No verified slide is available at this segment. This draft will use transcript context only.</p>}
    {!textOnly && image && <img className="ai-slide-preview" width={1200} height={675} src={`data:image/png;base64,${image}`} alt={`Slide ${slideNumber} to be shared`} />}
    {!textOnly && !image && !imageError && <p role="status">Preparing the pinned slide…</p>}
    {imageError && !textOnly && <p role="alert">{imageError}</p>}
    {configured === false && <p role="status">Set GEMINI_API_KEY in the backend environment and restart the backend. Manual authoring remains available.</p>}
    {error && <p className="study-artifact-error" role="alert">{error}</p>}
    <div className="study-artifact-save-actions">
      <button type="button" className="button button-primary" disabled={configured !== true || busy || (!textOnly && !image)} onClick={() => void generate()}>{busy ? 'Generating…' : 'Confirm and generate'}</button>
      <button type="button" className="button button-secondary" onClick={close}>{busy ? 'Cancel request' : 'Cancel'}</button>
    </div>
  </dialog>
}

export function generationMetadata(result: GenerationResult): AIGeneration {
  return { model: result.model, context: result.context, originalDraft: result.draft }
}

import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Eye, GitBranch, ListOrdered, Plus, Save, X } from 'lucide-react'
import {
  createStudyArtifact,
  getStudyArtifact,
  listStudyArtifactVersions,
  updateStudyArtifact,
} from '../../services/api'
import type { StudyArtifact, StudyArtifactFields, StudyArtifactVersion, TranscriptSegment } from '../../types/contracts'
import { AIGenerationDialog, generationMetadata } from './AIGenerationDialog'
import { readAIGeneration, toVisualization, type AIEvidence, type AIGeneration, type GenerationResult } from './aiVisualization'
import { FunctionPlotEditor, FunctionPlotView } from './FunctionPlotView'
import { FormulaExplanationEditor, FormulaExplanationView } from './FormulaExplanationView'
import {
  moveVisualizationNode,
  moveVisualizationConnection,
  nodeSvgLines,
  removeVisualizationConnection,
  removeVisualizationNode,
  readVisualizationContent,
  updateVisualizationConnection,
  updateVisualizationNode,
  validVisualization,
  type VisualizationConnection,
  type VisualizationContent,
  type VisualizationKind,
} from './studyArtifactModel'

interface StudyArtifactWorkspaceProps {
  lectureId: string
  recordingId: string
  pinnedPdfSha256: string | null
  pdfAvailable: boolean
  pdfUrl: string | null
  slideContextAvailable: boolean
  slideNumber: number | null
  segments: TranscriptSegment[]
  selectedSegment: TranscriptSegment | null
  artifacts: StudyArtifact[]
  listLoading: boolean
  listError: string
  refreshArtifacts: () => Promise<void>
  onSelectSegment: (segment: TranscriptSegment) => void
  onDirtyChange: (dirty: boolean) => void
}

interface EditorDraft {
  artifactId?: string
  revision?: number
  type: VisualizationKind
  title: string
  content: VisualizationContent
  sourceSegmentIds: string[]
  snapshots: StudyArtifactFields['transcriptSnapshots']
  slideNumbers: number[]
  excerpts: StudyArtifactFields['sourceTextExcerpts']
  pdfSha256: string
  recordingId?: string
  aiGeneration?: AIGeneration
}

const MAX_NODES = 10
const MAX_CONNECTIONS = 16

export function StudyArtifactWorkspace({
  lectureId,
  recordingId,
  pinnedPdfSha256,
  pdfAvailable,
  pdfUrl,
  slideContextAvailable,
  slideNumber,
  segments,
  selectedSegment,
  artifacts,
  listLoading,
  listError,
  refreshArtifacts,
  onSelectSegment,
  onDirtyChange,
}: StudyArtifactWorkspaceProps) {
  const [editor, setEditor] = useState<EditorDraft | null>(null)
  const [editing, setEditing] = useState(false)
  const [editorDirty, setEditorDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false)
  const [versions, setVersions] = useState<StudyArtifactVersion[]>([])
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [aiSelection, setAiSelection] = useState<TranscriptSegment | null>(null)

  useEffect(() => { onDirtyChange(editorDirty) }, [editorDirty, onDirtyChange])
  useEffect(() => {
    if (!editorDirty) return
    const warnBeforeExit = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeExit)
    return () => window.removeEventListener('beforeunload', warnBeforeExit)
  }, [editorDirty])

  const visibleArtifacts = useMemo(() => artifacts.filter((artifact) =>
    artifact.artifactType === 'visual_explanation' && (!artifact.recordingId || artifact.recordingId === recordingId)
      && artifact.transcriptSegmentIds.some((id) => segments.some((segment) => segment.id === id)),
  ), [artifacts, recordingId, segments])
  function openNew(type: VisualizationKind) {
    if (!selectedSegment || !pinnedPdfSha256 || !pdfAvailable) return
    onSelectSegment(selectedSegment)
    setEditor({
      type,
      title: type === 'flowchart' ? 'Flowchart' : 'Concept map',
      content: { visualType: type, nodes: [{ id: makeId(), label: '' }], connections: [] },
      sourceSegmentIds: [selectedSegment.id],
      snapshots: [{ segmentId: selectedSegment.id, text: selectedSegment.text }],
      slideNumbers: slideNumber ? [slideNumber] : [],
      excerpts: [{ sourceType: 'transcript', text: selectedSegment.text, transcriptSegmentId: selectedSegment.id }],
      pdfSha256: pinnedPdfSha256,
      recordingId,
    })
    setEditing(false)
    setEditorDirty(true)
    setSaveMessage('')
    setSaveError('')
    setVersions([])
  }

  async function openSaved(artifact: StudyArtifact) {
    if (editorDirty && !window.confirm('Discard your unsaved visual explanation changes?')) return
    setSaveError('')
    try {
      const current = await getStudyArtifact(lectureId, artifact.id)
      const content = readVisualizationContent(current.content)
      if (!content) throw new Error('This saved artifact uses a format this prototype cannot edit.')
      setEditor({
        artifactId: current.id,
        revision: current.revision,
        type: content.visualType,
        title: current.title,
        content,
        sourceSegmentIds: current.transcriptSegmentIds,
        snapshots: current.transcriptSnapshots,
        slideNumbers: current.slideNumbers,
        excerpts: current.sourceTextExcerpts,
        pdfSha256: current.pdfSha256,
        recordingId: current.recordingId ?? undefined,
        aiGeneration: readAIGeneration(current.content.aiGeneration),
      })
      setEditing(true)
      setEditorDirty(false)
      setSaveMessage('')
      setReviewOpen(false)
      const history = await listStudyArtifactVersions(lectureId, current.id)
      setVersions(history)
      setVersionsOpen(false)
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'This visual explanation could not be opened.')
    }
  }

  function closeEditor() {
    if (editorDirty && !window.confirm('Discard your unsaved visual explanation changes?')) return
    setEditor(null)
    setEditing(false)
    setEditorDirty(false)
    setReviewOpen(false)
    setSaveError('')
    setSaveMessage('')
    onDirtyChange(false)
  }

  function changeEditor(change: Partial<EditorDraft>) {
    setEditor((current) => current ? { ...current, ...change } : current)
    setEditorDirty(true)
    setSaveError('')
    setSaveMessage('')
    setReviewOpen(false)
  }

  function changeContent(content: VisualizationContent) {
    changeEditor({ content })
  }

  function acceptGenerated(result: GenerationResult, sources: TranscriptSegment[], slide: number | null) {
    if (!pinnedPdfSha256 || !aiSelection) return
    onSelectSegment(aiSelection)
    setEditor({
      type: result.visualType ?? 'flowchart', title: result.draft.title,
      content: toVisualization(result.draft, result.visualType ?? 'flowchart'),
      sourceSegmentIds: sources.map((segment) => segment.id),
      snapshots: sources.map((segment) => ({ segmentId: segment.id, text: segment.text })),
      slideNumbers: slide ? [slide] : [],
      excerpts: sources.map((segment) => ({ sourceType: 'transcript', text: segment.text, transcriptSegmentId: segment.id })),
      pdfSha256: pinnedPdfSha256, recordingId, aiGeneration: generationMetadata(result),
    })
    setAiSelection(null)
    setEditing(false)
    setEditorDirty(true)
    setSaveError('')
    setSaveMessage('')
    setVersions([])
  }

  function refreshTranscriptSnapshot() {
    if (!editor) return
    const currentById = new Map(segments.map((segment) => [segment.id, segment]))
    const sourceSegments = editor.sourceSegmentIds.map((id) => currentById.get(id))
    if (sourceSegments.some((segment) => !segment)) {
      setSaveError('A source transcript segment is missing. This artifact cannot be marked reviewed.')
      return
    }
    const available = sourceSegments.filter((segment): segment is TranscriptSegment => !!segment)
    const nextSnapshots = available.map((segment) => ({ segmentId: segment.id, text: segment.text }))
    const transcriptExcerpts = available.map((segment) => ({
      sourceType: 'transcript' as const,
      text: segment.text,
      transcriptSegmentId: segment.id,
    }))
    const pdfExcerpts = editor.excerpts.filter((excerpt) => excerpt.sourceType === 'pdf')
    changeEditor({ snapshots: nextSnapshots, excerpts: [...transcriptExcerpts, ...pdfExcerpts] })
  }

  async function saveDraft() {
    if (!editor || !validVisualization(editor.content)) {
      setSaveError('Add complete nodes and labeled connections before saving.')
      return
    }
    if (!editor.pdfSha256) {
      setSaveError('The recording has no verified PDF revision. The current lecture PDF cannot be substituted.')
      return
    }
    setSaving(true)
    setSaveError('')
    setSaveMessage('')
    const content = serializeContent(editor.content, editor.aiGeneration)
    try {
      const saved = editing && editor.artifactId && editor.revision
        ? await updateStudyArtifact(lectureId, editor.artifactId, {
          expectedRevision: editor.revision,
          title: editor.title,
          artifactType: 'visual_explanation',
          content,
          status: 'draft',
        })
        : await createStudyArtifact(lectureId, {
          schemaVersion: 1,
          artifactType: 'visual_explanation',
          title: editor.title,
          recordingId: editor.recordingId,
          transcriptSegmentIds: editor.sourceSegmentIds,
          transcriptSnapshots: editor.snapshots,
          pdfSha256: editor.pdfSha256,
          slideNumbers: editor.slideNumbers,
          sourceTextExcerpts: editor.excerpts,
          content,
          status: 'draft',
        })
      setEditor((current) => current ? { ...current, artifactId: saved.id, revision: saved.revision } : current)
      setEditing(true)
      setEditorDirty(false)
      setSaveMessage('Draft saved.')
      setReviewOpen(false)
      await refreshArtifacts()
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'The draft could not be saved. Your edits are still here.')
    } finally {
      setSaving(false)
    }
  }

  async function markReviewed() {
    if (!editor?.artifactId || !editor.revision || !reviewAcknowledged) return
    if (!pdfAvailable || editor.pdfSha256 !== pinnedPdfSha256) {
      setSaveError('The exact pinned PDF revision is unavailable or does not match this recording.')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      const saved = await updateStudyArtifact(lectureId, editor.artifactId, {
        expectedRevision: editor.revision,
        status: 'reviewed',
        recordingId: editor.recordingId,
        transcriptSegmentIds: editor.sourceSegmentIds,
        transcriptSnapshots: editor.snapshots,
        pdfSha256: editor.pdfSha256,
        slideNumbers: editor.slideNumbers,
        sourceTextExcerpts: editor.excerpts,
      })
      setEditor((current) => current ? { ...current, revision: saved.revision } : current)
      setEditorDirty(false)
      setReviewOpen(false)
      setSaveMessage('Marked reviewed. This records a human review state, not an automatic fact check.')
      await refreshArtifacts()
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'The artifact could not be marked reviewed. Your edits are still here.')
    } finally {
      setSaving(false)
    }
  }

  async function openVersions() {
    if (!editor?.artifactId) return
    try {
      setVersions(await listStudyArtifactVersions(lectureId, editor.artifactId))
      setVersionsOpen((open) => !open)
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Version history could not be loaded.')
    }
  }

  const sourceSlide = editor ? editor.slideNumbers[0] ?? null : slideNumber
  const editorSourceSegments = editor
    ? editor.sourceSegmentIds.map((id) => segments.find((segment) => segment.id === id)).filter((segment): segment is TranscriptSegment => !!segment)
    : selectedSegment ? [selectedSegment] : []
  const changedSourceIds = editor?.snapshots.filter((snapshot) => {
    const current = segments.find((segment) => segment.id === snapshot.segmentId)
    return !current || current.text !== snapshot.text
  }).map((snapshot) => snapshot.segmentId) ?? []

  return <section className="study-artifact-workspace" aria-labelledby="study-artifact-heading">
    <div className="study-artifact-heading-row">
      <div><p className="eyebrow">STUDY MATERIAL</p><h3 id="study-artifact-heading">Visual explanations</h3></div>
      <span className="study-artifact-note">Saved separately from the lecture</span>
    </div>
    {listLoading ? <p className="study-artifact-state" role="status">Loading saved visual explanations…</p> : null}
    {listError && <p className="study-artifact-error" role="alert">{listError}</p>}
    {!listLoading && !listError && visibleArtifacts.length === 0 && <p className="study-artifact-state">No visual explanations are saved for this recording yet.</p>}
    {visibleArtifacts.length > 0 && <ul className="study-artifact-list" aria-label="Saved visual explanations">
      {visibleArtifacts.map((artifact) => {
        const source = segments.find((segment) => artifact.transcriptSegmentIds.includes(segment.id))
        const type = readVisualizationContent(artifact.content)?.visualType
        return <li key={artifact.id}>
          <div><strong>{artifact.title}</strong><span>{type === 'flowchart' ? 'Flowchart' : type === 'concept_map' ? 'Concept map' : type === 'function_plot' ? 'Function plot' : type === 'formula_explanation' ? 'Formula explanation' : 'Visual explanation'} · {artifact.status}{readAIGeneration(artifact.content.aiGeneration) ? ' · AI-assisted' : ''}</span></div>
          <button type="button" className="button button-secondary study-artifact-open" onClick={() => void openSaved(artifact)}>
            <Eye size={16} /> Open{source ? ` · ${formatTime(source.startTime)}` : ''}
          </button>
        </li>
      })}
    </ul>}

    {!editor && <div className="study-artifact-start">
      <p>{selectedSegment ? 'Create a visual from the selected corrected transcript segment.' : 'Select a transcript segment to start a visual explanation.'}</p>
      {!pinnedPdfSha256 || !pdfAvailable ? <p className="study-artifact-warning" role="status">This recording has no available verified PDF revision. The artifact contract requires the exact pinned PDF, so a new artifact cannot be saved.</p> : null}
      <div className="study-artifact-type-actions">
        <button type="button" className="button button-secondary" disabled={!selectedSegment || !pinnedPdfSha256 || !pdfAvailable} onClick={() => openNew('flowchart')}><ListOrdered size={16} /> Start flowchart</button>
        <button type="button" className="button button-secondary" disabled={!selectedSegment || !pinnedPdfSha256 || !pdfAvailable} onClick={() => openNew('concept_map')}><GitBranch size={16} /> Start concept map</button>
        <button type="button" className="button button-primary" disabled={!selectedSegment || !pinnedPdfSha256 || !pdfUrl} onClick={() => {
          if (selectedSegment) { onSelectSegment(selectedSegment); setAiSelection(selectedSegment) }
        }}>Generate with AI</button>
      </div>
    </div>}

    {aiSelection && pinnedPdfSha256 && pdfUrl && <AIGenerationDialog
      lectureId={lectureId} recordingId={recordingId} pdfSha256={pinnedPdfSha256} pdfUrl={pdfUrl}
      slideNumber={slideContextAvailable ? slideNumber : null} selected={aiSelection} segments={segments}
      onClose={() => setAiSelection(null)} onGenerated={acceptGenerated}
    />}

    {editor && <div className="study-artifact-editor" aria-labelledby="study-artifact-editor-heading">
      <div className="study-artifact-editor-heading">
        <div><p className="eyebrow">{editing ? 'EDITING SAVED ARTIFACT' : 'NEW VISUAL EXPLANATION'}</p><h4 id="study-artifact-editor-heading">{editor.type === 'flowchart' ? 'Flowchart' : editor.type === 'concept_map' ? 'Concept map' : editor.type === 'formula_explanation' ? 'Formula explanation' : 'Function plot'}</h4></div>
        <button type="button" className="icon-button" aria-label="Close visual explanation editor" onClick={closeEditor}><X size={17} /></button>
      </div>

      {editor.aiGeneration && <div className="ai-draft-notice" role="status">
        <strong>AI-generated draft. Review before saving.</strong>
        <p>{editor.aiGeneration.context === 'slide-image' ? 'Used the selected slide image and transcript.' : 'Transcript-only context was used.'} Check each relationship against the source.</p>
        <details><summary>Original AI draft and evidence</summary>
          <p>{editor.aiGeneration.originalDraft.central_idea}</p>
          {'nodes' in editor.aiGeneration.originalDraft ? <>
            <ul>{editor.aiGeneration.originalDraft.nodes.map((node) => <li key={node.id}><strong>{node.label}</strong> {node.description} · {formatEvidence(node.evidence)}</li>)}</ul>
            <ul>{editor.aiGeneration.originalDraft.connections.map((edge, index) => <li key={index}>{edge.source} → {edge.target}: {edge.label} · {formatEvidence(edge.evidence)}</li>)}</ul>
          </> : 'formula' in editor.aiGeneration.originalDraft ? editor.aiGeneration.originalDraft.formula && <p>{editor.aiGeneration.originalDraft.formula.expression} · {formatEvidence(editor.aiGeneration.originalDraft.formula.evidence)}</p>
            : editor.aiGeneration.originalDraft.plot && <p>{editor.aiGeneration.originalDraft.plot.expression} · {formatEvidence(editor.aiGeneration.originalDraft.plot.evidence)}</p>}
          {editor.aiGeneration.originalDraft.uncertainty.map((note, index) => <p key={index}>{note}</p>)}
          <p>Evidence references describe the original draft and may no longer support your edits.</p>
        </details>
      </div>}

      <div className="study-artifact-source">
        <div><span className="study-artifact-source-label">Corrected transcript</span>{editorSourceSegments.length ? <ul className="study-artifact-source-segments">{editorSourceSegments.map((segment) => <li key={segment.id}>{segment.text}</li>)}</ul> : <p>The referenced transcript segment is unavailable.</p>}</div>
        <div className="study-artifact-source-meta">
          <span>{sourceSlide && pdfAvailable && slideContextAvailable
            ? `This artifact references pinned slide ${sourceSlide}. Select its transcript segment to return to the slide.`
            : sourceSlide && pdfAvailable
              ? `This artifact cites slide ${sourceSlide}, but the current player cannot verify its display alignment.`
              : 'No verified slide context is available for this recording.'}</span>
          <code title={editor.pdfSha256}>PDF revision · {editor.pdfSha256}</code>
        </div>
        {editing && changedSourceIds.length > 0 && <div className="study-artifact-warning" role="status">
          <p>The corrected transcript changed after this artifact was saved. Review its source again before marking it reviewed.</p>
          <button type="button" className="button button-secondary" onClick={refreshTranscriptSnapshot}>Use current transcript as source</button>
        </div>}
        {editing && !pdfAvailable && <p className="study-artifact-warning" role="alert">The pinned PDF is unavailable or unverifiable. This artifact can be viewed, but its source cannot be reviewed as verified.</p>}
        {editing && pinnedPdfSha256 !== editor.pdfSha256 && <p className="study-artifact-warning" role="alert">This artifact references a different PDF revision from the current recording. The lecture's current PDF will not be substituted.</p>}
      </div>

      <label className="study-artifact-title-field">Artifact title<input value={editor.title} maxLength={200} onChange={(event) => changeEditor({ title: event.target.value })} /></label>
      {editor.type === 'formula_explanation' && editor.content.formula
        ? <FormulaExplanationEditor formula={editor.content.formula} onChange={(formula) => changeContent({ ...editor.content, formula })} />
        : editor.type === 'function_plot' && editor.content.plot
        ? <FunctionPlotEditor plot={editor.content.plot} onChange={(plot) => changeContent({ ...editor.content, plot })} />
        : <VisualizationEditor content={editor.content} onChange={changeContent} />}
      {!validVisualization(editor.content) && <p className="study-artifact-validation" role="status">{editor.type === 'formula_explanation' ? 'Complete the formula and symbol meanings.' : editor.type === 'function_plot' ? 'Check the formula parameters and axis bounds.' : 'Complete each node and connection. A concept map needs at least two concepts and one labeled relationship.'}</p>}

      {saveError && <p className="study-artifact-error" role="alert">{saveError}</p>}
      {saveMessage && <p className="study-artifact-success" role="status">{saveMessage}</p>}
      <div className="study-artifact-save-actions">
        <button type="button" className="button button-primary" disabled={saving || !validVisualization(editor.content) || !editor.title.trim()} onClick={() => void saveDraft()}><Save size={16} /> {saving ? 'Saving…' : 'Save draft'}</button>
        {editing && editor.artifactId && <button type="button" className="button button-secondary" onClick={() => void openVersions()}><ChevronDown size={16} /> {versionsOpen ? 'Hide versions' : 'View versions'}</button>}
        {editing && editor.artifactId && editor.revision && <button type="button" className="button button-secondary" disabled={saving || editorDirty || !pdfAvailable || pinnedPdfSha256 !== editor.pdfSha256 || !editor.snapshots.every((snapshot) => segments.some((segment) => segment.id === snapshot.segmentId && segment.text === snapshot.text))} onClick={() => { setReviewOpen(true); setReviewAcknowledged(false); setSaveMessage('') }}>Review and mark reviewed</button>}
        <button type="button" className="button button-quiet" onClick={closeEditor}>Close</button>
      </div>
      {reviewOpen && <div className="study-artifact-review" aria-labelledby="study-artifact-review-heading">
        <h5 id="study-artifact-review-heading">Check the source before review</h5>
        <p>Compare the explanation with the corrected transcript above and the pinned slide in the presentation area. Marking this reviewed records a human decision; it does not certify factual accuracy.</p>
        <label><input type="checkbox" checked={reviewAcknowledged} onChange={(event) => setReviewAcknowledged(event.target.checked)} /> I checked this explanation against the available lecture source.</label>
        <button type="button" className="button button-primary" disabled={!reviewAcknowledged || saving} onClick={() => void markReviewed()}>{saving ? 'Saving…' : 'Mark reviewed'}</button>
      </div>}
      {versionsOpen && <ol className="study-artifact-versions" aria-label="Artifact version history">
        {versions.map((version) => <li key={version.revision}><div><strong>Revision {version.revision}</strong><time>{new Date(version.createdAt).toLocaleString()}</time><details><summary>View saved content</summary><pre>{JSON.stringify(version.snapshot.content, null, 2)}</pre></details></div></li>)}
      </ol>}
    </div>}
  </section>
}

export function VisualizationEditor({ content, onChange }: { content: VisualizationContent; onChange: (value: VisualizationContent) => void }) {
  function updateNode(nodeId: string, label: string) {
    onChange(updateVisualizationNode(content, nodeId, label))
  }
  function removeNode(nodeId: string) {
    onChange(removeVisualizationNode(content, nodeId))
  }
  function addNode() {
    if (content.nodes.length >= MAX_NODES) return
    onChange({ ...content, nodes: [...content.nodes, { id: makeId(), label: '' }] })
  }
  function updateConnection(id: string, patch: Partial<VisualizationConnection>) {
    onChange(updateVisualizationConnection(content, id, patch))
  }
  function addConnection() {
    if (content.connections.length >= MAX_CONNECTIONS) return
    onChange({
      ...content,
      connections: [...content.connections, {
        id: makeId(),
        fromNodeId: content.nodes[0]?.id ?? '',
        toNodeId: content.nodes[1]?.id ?? '',
        label: content.visualType === 'flowchart' ? 'leads to' : '',
      }],
    })
  }

  return <div className="study-artifact-composer">
    <div className="study-artifact-fields">
      <section aria-labelledby="visual-nodes-heading">
        <div className="study-artifact-field-heading"><h5 id="visual-nodes-heading">{content.visualType === 'flowchart' ? 'Steps' : 'Concepts'}</h5><button type="button" className="button button-quiet" disabled={content.nodes.length >= MAX_NODES} onClick={addNode}><Plus size={15} /> Add {content.visualType === 'flowchart' ? 'step' : 'concept'}</button></div>
        <ol className="visual-node-editor">
          {content.nodes.map((node, index) => <li key={node.id}>
            <label><span>{content.visualType === 'flowchart' ? `Step ${index + 1}` : `Concept ${index + 1}`}</span><input value={node.label} maxLength={60} placeholder={content.visualType === 'flowchart' ? 'Describe this step' : 'Name this concept'} onChange={(event) => updateNode(node.id, event.target.value)} /></label>
            <div className="visual-node-actions">
              <button type="button" className="icon-button" aria-label={`Move ${node.label || `item ${index + 1}`} up`} disabled={index === 0} onClick={() => onChange({ ...content, nodes: moveVisualizationNode(content.nodes, node.id, -1) })}><ArrowUp size={15} /></button>
              <button type="button" className="icon-button" aria-label={`Move ${node.label || `item ${index + 1}`} down`} disabled={index === content.nodes.length - 1} onClick={() => onChange({ ...content, nodes: moveVisualizationNode(content.nodes, node.id, 1) })}><ArrowDown size={15} /></button>
              <button type="button" className="icon-button" aria-label={`Remove ${node.label || `item ${index + 1}`}`} onClick={() => removeNode(node.id)}><X size={15} /></button>
            </div>
          </li>)}
        </ol>
      </section>
      <section aria-labelledby="visual-connections-heading">
        <div className="study-artifact-field-heading"><h5 id="visual-connections-heading">Connections</h5><button type="button" className="button button-quiet" disabled={content.connections.length >= MAX_CONNECTIONS || content.nodes.length < 2} onClick={addConnection}><Plus size={15} /> Add connection</button></div>
        {content.connections.length === 0 ? <p className="study-artifact-state">Add a labeled connection to explain how the steps or concepts relate.</p> : <ol className="visual-connection-editor">
      {content.connections.map((connection, index) => <li key={connection.id}>
            <label><span>From</span><select aria-label={`Connection ${index + 1} source`} value={connection.fromNodeId} onChange={(event) => updateConnection(connection.id, { fromNodeId: event.target.value })}>{content.nodes.map((node, nodeIndex) => <option key={node.id} value={node.id}>{node.label || `Item ${nodeIndex + 1}`}</option>)}</select></label>
            <label><span>{content.visualType === 'flowchart' ? 'Relationship' : 'Relationship label'}</span><input value={connection.label} maxLength={60} onChange={(event) => updateConnection(connection.id, { label: event.target.value })} placeholder={content.visualType === 'flowchart' ? 'leads to' : 'causes, contains, supports…'} /></label>
            <label><span>To</span><select aria-label={`Connection ${index + 1} destination`} value={connection.toNodeId} onChange={(event) => updateConnection(connection.id, { toNodeId: event.target.value })}>{content.nodes.map((node, nodeIndex) => <option key={node.id} value={node.id}>{node.label || `Item ${nodeIndex + 1}`}</option>)}</select></label>
            <div className="visual-connection-actions">
              <button type="button" className="icon-button" aria-label={`Move connection ${index + 1} up`} disabled={index === 0} onClick={() => onChange({ ...content, connections: moveVisualizationConnection(content.connections, connection.id, -1) })}><ArrowUp size={15} /></button>
              <button type="button" className="icon-button" aria-label={`Move connection ${index + 1} down`} disabled={index === content.connections.length - 1} onClick={() => onChange({ ...content, connections: moveVisualizationConnection(content.connections, connection.id, 1) })}><ArrowDown size={15} /></button>
              <button type="button" className="icon-button" aria-label={`Remove connection ${index + 1}`} onClick={() => onChange(removeVisualizationConnection(content, connection.id))}><X size={15} /></button>
            </div>
          </li>)}
        </ol>}
      </section>
    </div>
    <div className="study-artifact-preview"><div className="study-artifact-field-heading"><h5>Live preview</h5><span>Editable diagram</span></div><VisualizationPreview content={content} /></div>
  </div>
}

export function VisualizationPreview({ content, saved = false }: { content: VisualizationContent; saved?: boolean }) {
  const markerId = `visual-arrow-${useId().replace(/:/g, '')}`
  if (content.visualType === 'formula_explanation') return <FormulaExplanationView formula={content.formula} />
  if (content.visualType === 'function_plot') return <FunctionPlotView plot={content.plot} />
  const flow = content.visualType === 'flowchart'
  const width = saved && flow ? 380 : 640
  const height = flow ? Math.max(260, 100 + content.nodes.length * 116) : 480
  const positions = content.nodes.map((_, index) => {
    if (flow) return { x: width / 2, y: 58 + index * 116 }
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(content.nodes.length, 2)
    return { x: width / 2 + Math.cos(angle) * 210, y: height / 2 + Math.sin(angle) * 155 }
  })
  const nodeById = new Map(content.nodes.map((node, index) => [node.id, { node, position: positions[index], index }]))

  return <div className={`visualization-preview-scroll ${flow ? 'is-flowchart' : 'is-concept-map'}`} role="region" aria-label={`${flow ? 'Flowchart' : 'Concept map'} diagram`} tabIndex={0}>
    <svg className="visualization-preview-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${flow ? 'Flowchart' : 'Concept map'} ${saved ? 'visualization' : 'live preview'}`}>
      <title>{`${flow ? 'Flowchart' : 'Concept map'} ${saved ? 'visualization' : 'live preview'}`}</title>
      <desc>Nodes and labeled relationships, shown in their current editor order.</desc>
      <defs><marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
      {content.connections.map((connection) => {
        const from = nodeById.get(connection.fromNodeId)
        const to = nodeById.get(connection.toNodeId)
        if (!from || !to || connection.fromNodeId === connection.toNodeId) return null
        const fromHalfWidth = flow ? (saved ? 110 : 160) : 75
        const fromHalfHeight = flow ? 36 : 34
        const dx = to.position.x - from.position.x
        const dy = to.position.y - from.position.y
        const fromScale = Math.min(
          dx === 0 ? Number.POSITIVE_INFINITY : fromHalfWidth / Math.abs(dx),
          dy === 0 ? Number.POSITIVE_INFINITY : fromHalfHeight / Math.abs(dy),
        )
        const toScale = Math.min(
          dx === 0 ? Number.POSITIVE_INFINITY : fromHalfWidth / Math.abs(dx),
          dy === 0 ? Number.POSITIVE_INFINITY : fromHalfHeight / Math.abs(dy),
        )
        const startX = from.position.x + dx * fromScale
        const startY = from.position.y + dy * fromScale
        const endX = to.position.x - dx * toScale
        const endY = to.position.y - dy * toScale
        const labelX = (startX + endX) / 2
        const labelY = (startY + endY) / 2
        return <g key={connection.id} className="visualization-edge">
          <line x1={startX} y1={startY} x2={endX} y2={endY} markerEnd={`url(#${markerId})`} />
          {connection.label && <text x={labelX + (flow ? 12 : 0)} y={labelY - (flow ? 2 : 8)} textAnchor={flow ? 'start' : 'middle'}>{nodeSvgLines(connection.label, 24).map((line, index) => <tspan key={`${connection.id}-label-${index}`} x={labelX + (flow ? 12 : 0)} dy={index === 0 ? 0 : '1.1em'}>{line}</tspan>)}</text>}
        </g>
      })}
      {content.nodes.map((node, index) => {
        const position = positions[index]
        const lines = nodeSvgLines(node.label || `Item ${index + 1}`)
        const boxWidth = flow ? (saved ? 220 : 320) : 150
        const boxHeight = flow ? 72 : 68
        return <g key={node.id} className={flow ? 'visualization-node flowchart-node' : 'visualization-node concept-node'}>
          <rect x={position.x - boxWidth / 2} y={position.y - boxHeight / 2} width={boxWidth} height={boxHeight} rx={flow ? 9 : 18} />
          {lines.map((line, lineIndex) => <text key={`${node.id}-${lineIndex}`} x={position.x} y={position.y + (lineIndex - (lines.length - 1) / 2) * 18 + 5} textAnchor="middle">{line}</text>)}
        </g>
      })}
    </svg>
    <div className="visually-hidden">
      <ol>{content.nodes.map((node) => <li key={node.id}>{node.label || 'Empty node'}</li>)}</ol>
      <ul>{content.connections.map((connection) => <li key={connection.id}>{nodeById.get(connection.fromNodeId)?.node.label || 'Unknown node'} {connection.label} {nodeById.get(connection.toNodeId)?.node.label || 'Unknown node'}</li>)}</ul>
    </div>
  </div>
}

function serializeContent(content: VisualizationContent, aiGeneration?: AIGeneration): Record<string, unknown> {
  return { visualType: content.visualType, nodes: content.nodes, connections: content.connections,
    ...(content.plot ? { plot: content.plot } : {}), ...(content.formula ? { formula: content.formula } : {}), ...(aiGeneration ? { aiGeneration } : {}) }
}

function formatEvidence(evidence: AIEvidence[]): string {
  return evidence.map((item) => `${item.source === 'slide' ? `Slide ${item.slide_number}` : `Segment ${item.segment_id}`} (${item.basis})`).join(', ')
}

function makeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `visual-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function formatTime(seconds: number): string {
  const whole = Math.floor(seconds || 0)
  return `${Math.floor(whole / 60).toString().padStart(2, '0')}:${(whole % 60).toString().padStart(2, '0')}`
}

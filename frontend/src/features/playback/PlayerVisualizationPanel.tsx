import { useState } from 'react'
import type { TranscriptSegment } from '../../types/contracts'
import { VisualizationPreview } from './StudyArtifactWorkspace'
import { visualizationStatusLabel, type PlayerVisualization } from './playerVisualizations'
import { readAIGeneration } from './aiVisualization'

export function PlayerVisualizationPanel({ segment, visuals, loading, error, onRetry, onSelectSegment }: {
  segment: TranscriptSegment | null
  visuals: PlayerVisualization[]
  loading: boolean
  error: string
  onRetry: () => void
  onSelectSegment: (segment: TranscriptSegment) => void
}) {
  const [choice, setChoice] = useState<{ segmentId: string; artifactId: string } | null>(null)
  const selected = visuals.find((item) => choice && choice.segmentId === segment?.id && item.artifact.id === choice.artifactId) ?? visuals[0]

  return <section className="player-visualizations" aria-labelledby="player-visualizations-heading">
    <div className="player-visualizations-heading">
      <div><p className="eyebrow">STUDY CONTEXT</p><h2 id="player-visualizations-heading">Visual explanation</h2></div>
      {selected && !error && <span className="player-visualization-status">{visualizationStatusLabel(selected.artifact, selected.warnings.length > 0)}</span>}
    </div>
    {loading && !selected ? <p role="status">Loading visual explanations…</p> : error ? <div role="alert"><p>Visual explanations could not be loaded. {error}</p><button type="button" className="button button-secondary" onClick={onRetry}>Retry</button></div>
      : !segment ? <p>Select a transcript segment or play the lecture to see its visual explanation when available.</p>
        : !selected ? <p>No visual explanation is linked to this transcript segment.</p>
          : <>
            {visuals.length > 1 && <label className="player-visualization-choice">Explanation for this segment
              <select value={selected.artifact.id} onChange={(event) => setChoice({ segmentId: segment.id, artifactId: event.target.value })}>
                {visuals.map(({ artifact, warnings }) => <option key={artifact.id} value={artifact.id}>{artifact.title} · {visualizationStatusLabel(artifact, warnings.length > 0)}</option>)}
              </select>
            </label>}
            <h3>{selected.artifact.title}</h3>
            <p className="player-visualization-credit">{readAIGeneration(selected.artifact.content.aiGeneration) ? 'AI-assisted study material. Check the source before relying on it.' : 'Human-authored study material. Review status records a human decision.'}</p>
            {selected.warnings.length > 0 && <div className="player-visualization-warning" role="status">{selected.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div>}
            {selected.canShow && selected.content && <>
              <VisualizationPreview content={selected.content} saved />
              <details className="player-visualization-text"><summary>{selected.content.visualType === 'formula_explanation' ? 'Formula details' : selected.content.visualType === 'function_plot' ? 'Read plot parameters' : 'Read diagram as text'}</summary>
                {selected.content.formula && <p>{selected.content.formula.expression} · {selected.content.formula.explanation}</p>}
                {selected.content.plot && <p>{selected.content.plot.expression}. X: {selected.content.plot.x_min} to {selected.content.plot.x_max}. Y: {selected.content.plot.y_min} to {selected.content.plot.y_max}.</p>}
                <ol>{selected.content.nodes.map((node) => <li key={node.id}>{node.label}</li>)}</ol>
                <ul>{selected.content.connections.map((connection) => <li key={connection.id}>
                  {selected.content?.nodes.find((node) => node.id === connection.fromNodeId)?.label} {connection.label} {selected.content?.nodes.find((node) => node.id === connection.toNodeId)?.label}
                </li>)}</ul>
              </details>
            </>}
            <div className="player-visualization-source">
              <strong>Saved transcript source</strong>
              <p>{selected.snapshot ?? 'No saved text snapshot is available for this segment.'}</p>
              <details><summary>Source references</summary>
                <p>{selected.artifact.slideNumbers.length ? `Referenced slides: ${selected.artifact.slideNumbers.join(', ')}` : 'No slide numbers were recorded.'}</p>
                <p>PDF revision <code>{selected.artifact.pdfSha256}</code></p>
              </details>
              <button type="button" className="button button-secondary" onClick={() => onSelectSegment(segment)}>Go to source segment</button>
            </div>
          </>}
  </section>
}

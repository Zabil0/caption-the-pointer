import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VisualizationEditor, VisualizationPreview } from './StudyArtifactWorkspace'
import type { VisualizationContent } from './studyArtifactModel'

const content: VisualizationContent = {
  visualType: 'concept_map',
  nodes: [
    { id: 'a', label: 'Neuron' },
    { id: 'b', label: 'Activation function' },
  ],
  connections: [{ id: 'ab', fromNodeId: 'a', toNodeId: 'b', label: 'uses to produce output' }],
}

describe('visual explanation authoring markup', () => {
  it('renders labeled native controls for editing and ordering concepts and connections', () => {
    const markup = renderToStaticMarkup(createElement(VisualizationEditor, { content, onChange: () => undefined }))

    expect(markup).toContain('Concept 1')
    expect(markup).toContain('Activation function')
    expect(markup).toContain('Connection 1 source')
    expect(markup).toContain('Relationship label')
    expect(markup).toContain('Move Neuron up')
    expect(markup).toContain('Remove connection 1')
    expect(markup).toContain('Add concept')
    expect(markup).toContain('Add connection')
    expect(markup).toContain('<button')
    expect(markup).toContain('type="button"')
  })

  it('renders an accessible live preview with actual node and relationship content', () => {
    const markup = renderToStaticMarkup(createElement(VisualizationPreview, { content }))

    expect(markup).toContain('role="img"')
    expect(markup).toContain('<title>Concept map live preview</title>')
    expect(markup).toContain('Nodes and labeled relationships')
    expect(markup).toContain('Neuron')
    expect(markup).toContain('Activation')
    expect(markup).toContain('uses to produce output')
    expect(markup).toContain('marker-end')
  })
})

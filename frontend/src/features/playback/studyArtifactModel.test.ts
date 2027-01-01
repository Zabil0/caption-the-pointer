import { describe, expect, it } from 'vitest'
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
  type VisualizationContent,
} from './studyArtifactModel'

const flowchart: VisualizationContent = {
  visualType: 'flowchart',
  nodes: [{ id: 'a', label: 'Input' }, { id: 'b', label: 'Hidden layer' }],
  connections: [{ id: 'ab', fromNodeId: 'a', toNodeId: 'b', label: 'passes through' }],
}

describe('human-authored visualization model', () => {
  it('accepts a complete flowchart and concept map content shape', () => {
    expect(validVisualization(flowchart)).toBe(true)
    expect(validVisualization({
      visualType: 'concept_map',
      nodes: [{ id: 'x', label: 'Neuron' }, { id: 'y', label: 'Sigmoid' }],
      connections: [{ id: 'xy', fromNodeId: 'x', toNodeId: 'y', label: 'uses' }],
    })).toBe(true)
  })

  it('requires complete node labels and labeled connections', () => {
    expect(validVisualization({ ...flowchart, nodes: [{ id: 'a', label: '' }] })).toBe(false)
    expect(validVisualization({
      ...flowchart,
      connections: [{ id: 'loop', fromNodeId: 'a', toNodeId: 'a', label: 'self' }],
    })).toBe(false)
    expect(validVisualization({ ...flowchart, connections: [] })).toBe(true)
    expect(validVisualization({ ...flowchart, visualType: 'concept_map', connections: [] })).toBe(false)
  })

  it('moves nodes in order without changing their identities or connections', () => {
    const reordered = moveVisualizationNode(flowchart.nodes, 'b', -1)
    expect(reordered.map((node) => node.id)).toEqual(['b', 'a'])
    expect(flowchart.connections[0]).toEqual({ id: 'ab', fromNodeId: 'a', toNodeId: 'b', label: 'passes through' })
    expect(moveVisualizationNode(flowchart.nodes, 'a', -1)).toBe(flowchart.nodes)
  })

  it('moves connection ordering without changing connection identity', () => {
    const connections = [
      { id: 'one', fromNodeId: 'a', toNodeId: 'b', label: 'first' },
      { id: 'two', fromNodeId: 'b', toNodeId: 'a', label: 'second' },
    ]
    expect(moveVisualizationConnection(connections, 'two', -1).map((item) => item.id)).toEqual(['two', 'one'])
  })

  it('edits and removes nodes and labeled connections by stable identity', () => {
    const renamed = updateVisualizationNode(flowchart, 'a', 'Input layer')
    expect(renamed.nodes[0]).toEqual({ id: 'a', label: 'Input layer' })
    const relabeled = updateVisualizationConnection(renamed, 'ab', { label: 'feeds' })
    expect(relabeled.connections[0].label).toBe('feeds')
    expect(removeVisualizationConnection(relabeled, 'ab').connections).toEqual([])
    const withoutInput = removeVisualizationNode(relabeled, 'a')
    expect(withoutInput.nodes.map((node) => node.id)).toEqual(['b'])
    expect(withoutInput.connections).toEqual([])
  })

  it('reads supported saved content and leaves unknown formats unavailable for editing', () => {
    expect(readVisualizationContent({ visualType: 'flowchart', nodes: [], connections: [] })).toEqual({
      visualType: 'flowchart', nodes: [], connections: [],
    })
    expect(readVisualizationContent({ visualType: 'generated_chart', nodes: [], connections: [] })).toBeNull()
  })

  it('wraps long labels into readable preview lines', () => {
    expect(nodeSvgLines('A sequence of small learning steps')).toEqual(['A sequence of small', 'learning steps'])
    expect(nodeSvgLines('One two three four five six seven eight nine ten eleven twelve')).toHaveLength(3)
    expect(nodeSvgLines('x'.repeat(48))).toHaveLength(3)
  })
})

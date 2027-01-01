import { validPlot, type PlotDefinition } from './functionPlot'
import { validFormula, type FormulaDefinition } from './formulaExplanation'

export type VisualizationKind = 'flowchart' | 'concept_map' | 'function_plot' | 'formula_explanation'

export interface VisualizationNode {
  id: string
  label: string
}

export interface VisualizationConnection {
  id: string
  fromNodeId: string
  toNodeId: string
  label: string
}

export interface VisualizationContent {
  visualType: VisualizationKind
  nodes: VisualizationNode[]
  connections: VisualizationConnection[]
  plot?: PlotDefinition
  formula?: FormulaDefinition
}

export function readVisualizationContent(value: Record<string, unknown>): VisualizationContent | null {
  const visualType = value.visualType
  const nodes = value.nodes
  const connections = value.connections
  if (visualType === 'formula_explanation') {
    return validFormula(value.formula) ? { visualType, formula: value.formula, nodes: [], connections: [] } : null
  }
  if (visualType === 'function_plot') {
    return validPlot(value.plot) ? { visualType, plot: value.plot, nodes: [], connections: [] } : null
  }
  if ((visualType !== 'flowchart' && visualType !== 'concept_map') || !Array.isArray(nodes) || !Array.isArray(connections)) return null
  if (!nodes.every(isNode) || !connections.every(isConnection)) return null
  return { visualType, nodes, connections }
}

function isNode(value: unknown): value is VisualizationNode {
  return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string'
    && 'label' in value && typeof value.label === 'string'
}

function isConnection(value: unknown): value is VisualizationConnection {
  return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string'
    && 'fromNodeId' in value && typeof value.fromNodeId === 'string'
    && 'toNodeId' in value && typeof value.toNodeId === 'string'
    && 'label' in value && typeof value.label === 'string'
}

export function moveVisualizationNode(nodes: VisualizationNode[], nodeId: string, delta: -1 | 1): VisualizationNode[] {
  const from = nodes.findIndex((node) => node.id === nodeId)
  const to = from + delta
  if (from < 0 || to < 0 || to >= nodes.length) return nodes
  const result = [...nodes]
  ;[result[from], result[to]] = [result[to], result[from]]
  return result
}

export function updateVisualizationNode(content: VisualizationContent, nodeId: string, label: string): VisualizationContent {
  return { ...content, nodes: content.nodes.map((node) => node.id === nodeId ? { ...node, label } : node) }
}

export function removeVisualizationNode(content: VisualizationContent, nodeId: string): VisualizationContent {
  return {
    ...content,
    nodes: content.nodes.filter((node) => node.id !== nodeId),
    connections: content.connections.filter((connection) => connection.fromNodeId !== nodeId && connection.toNodeId !== nodeId),
  }
}

export function updateVisualizationConnection(
  content: VisualizationContent,
  connectionId: string,
  patch: Partial<VisualizationConnection>,
): VisualizationContent {
  return {
    ...content,
    connections: content.connections.map((connection) => connection.id === connectionId
      ? { ...connection, ...patch }
      : connection),
  }
}

export function removeVisualizationConnection(content: VisualizationContent, connectionId: string): VisualizationContent {
  return { ...content, connections: content.connections.filter((connection) => connection.id !== connectionId) }
}

export function moveVisualizationConnection(
  connections: VisualizationConnection[],
  connectionId: string,
  delta: -1 | 1,
): VisualizationConnection[] {
  const from = connections.findIndex((connection) => connection.id === connectionId)
  const to = from + delta
  if (from < 0 || to < 0 || to >= connections.length) return connections
  const result = [...connections]
  ;[result[from], result[to]] = [result[to], result[from]]
  return result
}

export function validVisualization(content: VisualizationContent): boolean {
  if (content.visualType === 'formula_explanation') return validFormula(content.formula)
  if (content.visualType === 'function_plot') return validPlot(content.plot)
  if (content.nodes.length < (content.visualType === 'concept_map' ? 2 : 1) || content.nodes.length > 10) return false
  const ids = new Set(content.nodes.map((node) => node.id))
  if (content.nodes.some((node) => !node.label.trim() || node.label.length > 60)) return false
  if (content.visualType === 'concept_map' && content.connections.length === 0) return false
  return content.connections.length <= 16 && content.connections.every((connection) =>
    ids.has(connection.fromNodeId) && ids.has(connection.toNodeId)
      && connection.fromNodeId !== connection.toNodeId
      && (content.visualType === 'flowchart' || !!connection.label.trim()) && connection.label.length <= 60,
  )
}

export function nodeSvgLines(label: string, maxLength = 21): string[] {
  const words = label.trim().split(/\s+/).filter(Boolean).flatMap((word) => {
    if (word.length <= maxLength) return [word]
    return word.match(new RegExp(`.{1,${maxLength}}`, 'g')) ?? [word]
  })
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (line && next.length > maxLength) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  if (lines.length <= 3) return lines
  return [...lines.slice(0, 2), `${lines.slice(2).join(' ').slice(0, maxLength - 1)}…`]
}

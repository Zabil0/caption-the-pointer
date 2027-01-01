import { useId } from 'react'
import { samplePlot, validPlot, type PlotDefinition, type PlotOperation } from './functionPlot'

export function FunctionPlotView({ plot }: { plot?: PlotDefinition }) {
  const clipId = `plot-clip-${useId().replace(/:/g, '')}`
  if (!plot || !validPlot(plot)) return <p role="status">Enter valid, bounded parameters to preview the plot.</p>
  const left = 64, top = 24, width = 460, height = 250
  const x = (n: number) => left + (n - plot.x_min) / (plot.x_max - plot.x_min) * width
  const y = (n: number) => top + height - (n - plot.y_min) / (plot.y_max - plot.y_min) * height
  const points = samplePlot(plot).map((p) => `${x(p.x)},${y(p.y)}`).join(' ')
  return <figure className="function-plot">
    <svg viewBox="0 0 560 330" role="img" aria-label={`${plot.name}, ${plot.expression}. X from ${plot.x_min} to ${plot.x_max}, Y from ${plot.y_min} to ${plot.y_max}.`}>
      <title>{plot.name}</title>
      <defs><clipPath id={clipId}><rect x={left} y={top} width={width} height={height} /></clipPath></defs>
      {Array.from({ length: 5 }, (_, i) => {
        const px = left + width * i / 4, py = top + height * i / 4
        return <g key={i} className="plot-tick">
          <line x1={px} x2={px} y1={top} y2={top + height} />
          <line x1={left} x2={left + width} y1={py} y2={py} />
          <text x={px} y={top + height + 18} textAnchor="middle">{Number((plot.x_min + (plot.x_max - plot.x_min) * i / 4).toPrecision(4))}</text>
          <text x={left - 8} y={py + 4} textAnchor="end">{Number((plot.y_max - (plot.y_max - plot.y_min) * i / 4).toPrecision(4))}</text>
        </g>
      })}
      <g clipPath={`url(#${clipId})`}>
        {plot.x_min <= 0 && plot.x_max >= 0 && <line className="plot-axis" x1={x(0)} x2={x(0)} y1={top} y2={top + height} />}
        {plot.y_min <= 0 && plot.y_max >= 0 && <line className="plot-axis" x1={left} x2={left + width} y1={y(0)} y2={y(0)} />}
        <polyline className="plot-curve" points={points} />
      </g>
      <text x={left + width / 2} y="320" textAnchor="middle">{plot.x_label || 'x'}</text>
      <text transform="translate(15 149) rotate(-90)" textAnchor="middle">{plot.y_label || 'y'}</text>
    </svg>
    <figcaption>{plot.expression} · {plot.operation}({plot.a}x + {plot.b})</figcaption>
  </figure>
}

export function FunctionPlotEditor({ plot, onChange }: { plot: PlotDefinition; onChange: (plot: PlotDefinition) => void }) {
  const numeric = ['a', 'b', 'x_min', 'x_max', 'y_min', 'y_max'] as const
  const labels = { a: 'Coefficient a', b: 'Offset b', x_min: 'X minimum', x_max: 'X maximum', y_min: 'Y minimum', y_max: 'Y maximum' }
  return <div className="study-artifact-composer">
    <div className="study-artifact-fields">
      {(['name', 'expression', 'x_label', 'y_label'] as const).map((key) => <label className="study-artifact-title-field" key={key}>
        {{ name: 'Function name', expression: 'Source expression', x_label: 'X axis label', y_label: 'Y axis label' }[key]}
        <input value={plot[key]} maxLength={key === 'expression' ? 200 : 120} onChange={(event) => onChange({ ...plot, [key]: event.target.value })} />
      </label>)}
      <label className="study-artifact-title-field">Operation on ax + b
        <select value={plot.operation} onChange={(event) => onChange({ ...plot, operation: event.target.value as PlotOperation })}>
          {(['linear', 'square', 'sigmoid', 'relu', 'tanh', 'exp'] as const).map((op) => <option key={op} value={op}>{op}</option>)}
        </select>
      </label>
      {numeric.map((key) => <label className="study-artifact-title-field" key={key}>{labels[key]}
        <input type="number" step="any" min="-100" max="100" value={Number.isFinite(plot[key]) ? plot[key] : ''}
          onChange={(event) => onChange({ ...plot, [key]: event.target.valueAsNumber })} />
      </label>)}
    </div>
    <div className="study-artifact-preview"><h5>Live preview</h5><FunctionPlotView plot={plot} /></div>
  </div>
}

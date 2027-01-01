import type { FormulaDefinition } from './formulaExplanation'
import katex from 'katex'
import 'katex/dist/katex.min.css'

function MathExpression({ formula }: { formula: FormulaDefinition }) {
  if (formula.latex) {
    try {
      const html = katex.renderToString(formula.latex, {
        displayMode: true, throwOnError: true, trust: false, maxExpand: 100, maxSize: 20,
      })
      return <div className="formula-expression formula-math" dangerouslySetInnerHTML={{ __html: html }} />
    } catch {
      // Keep older or invalid expressions readable.
    }
  }
  return <p className="formula-expression">{formula.expression}</p>
}

export function FormulaExplanationView({ formula }: { formula?: FormulaDefinition }) {
  if (!formula) return <p role="status">No formula is available.</p>
  return <section className="formula-explanation" aria-label="Formula explanation">
    <h5>{formula.name}</h5>
    <MathExpression formula={formula} />
    <p className="player-visualization-credit">{formula.basis === 'background'
      ? 'Standard background knowledge · verify against the lecture'
      : 'Formula from the selected source'}</p>
    <p>{formula.explanation}</p>
    <dl>{formula.symbols.map((item, index) => <div key={index}><dt>{item.symbol}</dt><dd>{item.meaning}</dd></div>)}</dl>
  </section>
}

export function FormulaExplanationEditor({ formula, onChange }: { formula: FormulaDefinition; onChange: (value: FormulaDefinition) => void }) {
  return <div className="study-artifact-composer">
    <div className="study-artifact-fields">
      {(['name', 'expression', 'explanation'] as const).map((key) => <label className="study-artifact-title-field" key={key}>
        {{ name: 'Formula name', expression: 'Expression', explanation: 'Explanation and assumptions' }[key]}
        <textarea value={formula[key]} maxLength={{ name: 120, expression: 300, explanation: 1000 }[key]}
          onChange={(event) => onChange({ ...formula, [key]: event.target.value, ...(key === 'expression' ? { latex: '' } : {}) })} />
      </label>)}
      <label className="study-artifact-title-field">LaTeX (optional)
        <textarea value={formula.latex ?? ''} maxLength={600} placeholder={'MSE = \\frac{1}{n} \\sum_{i=1}^{n} (y_i-\\hat{y}_i)^2'}
          onChange={(event) => onChange({ ...formula, latex: event.target.value })} />
      </label>
      {formula.symbols.map((item, index) => <div key={index} className="study-artifact-fields">
        {(['symbol', 'meaning'] as const).map((key) => <label className="study-artifact-title-field" key={key}>
          {key === 'symbol' ? 'Symbol' : 'Meaning'}
          <input value={item[key]} maxLength={key === 'symbol' ? 60 : 240} onChange={(event) => onChange({
            ...formula, symbols: formula.symbols.map((symbol, i) => i === index ? { ...symbol, [key]: event.target.value } : symbol),
          })} />
        </label>)}
        <button type="button" className="button button-secondary" disabled={formula.symbols.length <= 1}
          onClick={() => onChange({ ...formula, symbols: formula.symbols.filter((_, i) => i !== index) })}>Remove symbol</button>
      </div>)}
      <button type="button" className="button button-secondary" disabled={formula.symbols.length >= 8}
        onClick={() => onChange({ ...formula, symbols: [...formula.symbols, { symbol: '', meaning: '' }] })}>Add symbol</button>
    </div>
    <div className="study-artifact-preview"><h5>Live preview</h5><FormulaExplanationView formula={formula} /></div>
  </div>
}

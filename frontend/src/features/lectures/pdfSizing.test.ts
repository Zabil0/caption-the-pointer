import { describe, expect, it } from 'vitest'
import { fitPageScale } from './pdfSizing'

describe('PDF page fit', () => {
  it('fits a wide slide inside both stage dimensions', () => {
    const scale = fitPageScale(960, 540, 500, 300, 1.65)
    expect(960 * scale).toBeCloseTo(500, 10)
    expect(540 * scale).toBeCloseTo(281.25, 10)
  })

  it('fits a portrait page by height when the stage is short', () => {
    const scale = fitPageScale(612, 792, 420, 280, 1.65)
    expect(612 * scale).toBeCloseTo(216.36, 1)
    expect(792 * scale).toBeCloseTo(280, 10)
  })

  it('returns zero for a zero-size layout until it can be measured', () => {
    expect(fitPageScale(960, 540, 0, 300, 1.65)).toBe(0)
  })
})

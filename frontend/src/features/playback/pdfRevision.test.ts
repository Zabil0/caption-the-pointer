import { describe, expect, it } from 'vitest'
import { getVerifiedPdfRevisionUrl } from './pdfRevision'

describe('recording PDF revision matching', () => {
  it('returns a revision URL only when the saved and available content hashes match', () => {
    const hash = 'a'.repeat(64)
    expect(getVerifiedPdfRevisionUrl('lecture-1', hash, hash)).toBe(`/api/lectures/lecture-1/pdf/revisions/${hash}`)
    expect(getVerifiedPdfRevisionUrl('lecture-1', hash, 'b'.repeat(64))).toBeNull()
    expect(getVerifiedPdfRevisionUrl('lecture-1', undefined, hash)).toBeNull()
  })
})

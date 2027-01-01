import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createStudyArtifact,
  deleteStudyArtifact,
  getStudyArtifact,
  listStudyArtifacts,
  listStudyArtifactVersions,
  updateStudyArtifact,
} from './api'
import type { StudyArtifactFields } from '../types/contracts'

const payload: StudyArtifactFields = {
  schemaVersion: 1,
  artifactType: 'study_note',
  title: 'Source note',
  recordingId: 'recording-1',
  transcriptSegmentIds: ['segment-1'],
  transcriptSnapshots: [{ segmentId: 'segment-1', text: 'Corrected words.' }],
  pdfSha256: 'a'.repeat(64),
  slideNumbers: [2],
  sourceTextExcerpts: [
    { sourceType: 'transcript', transcriptSegmentId: 'segment-1', text: 'Corrected words.' },
    { sourceType: 'pdf', slideNumber: 2, text: 'A slide label', region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } },
  ],
  content: { body: 'Notes stay separate from the source.' },
  status: 'draft',
}

afterEach(() => vi.unstubAllGlobals())

describe('study artifact API client', () => {
  it('uses the lecture-scoped collection and item routes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'artifact-1' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'artifact-1' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listStudyArtifacts('lecture-1')).resolves.toEqual([])
    await createStudyArtifact('lecture-1', payload)
    await getStudyArtifact('lecture-1', 'artifact-1')

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/lectures/lecture-1/study-artifacts',
      '/api/lectures/lecture-1/study-artifacts',
      '/api/lectures/lecture-1/study-artifacts/artifact-1',
    ])
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual(payload)
  })

  it('sends optimistic revision on update and handles soft-delete 204', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'artifact-1', revision: 2 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ revision: 1 }]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await updateStudyArtifact('lecture-1', 'artifact-1', { expectedRevision: 1, title: 'Revised' })
    await expect(deleteStudyArtifact('lecture-1', 'artifact-1', 2)).resolves.toBeUndefined()
    await expect(listStudyArtifactVersions('lecture-1', 'artifact-1')).resolves.toEqual([{ revision: 1 }])

    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'PATCH' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ expectedRevision: 1, title: 'Revised' })
    expect(fetchMock.mock.calls[1][0]).toBe('/api/lectures/lecture-1/study-artifacts/artifact-1?expectedRevision=2')
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'DELETE' })
  })
})

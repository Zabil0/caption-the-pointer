import type { Lecture, StudyArtifact, StudyArtifactFields, StudyArtifactVersion, TranscriptSegment } from '../types/contracts'
import type { GenerationInput, GenerationResult } from '../features/playback/aiVisualization'

export interface HealthResponse {
  status: 'ok'
  database: 'ok'
  service: string
}

export interface LectureInput {
  title: string
  subject: string
  lecturer?: string
}

export interface PdfRevisionInfo {
  sha256: string
  sizeBytes: number
}

export type RecordingTranscriptSegment = TranscriptSegment

export function getVisualizationGenerationStatus(): Promise<{ configured: boolean; model: string }> {
  return request('/api/lectures/visualization-generation/status')
}

export function generateVisualization(
  lectureId: string, recordingId: string, input: GenerationInput, signal: AbortSignal,
): Promise<GenerationResult> {
  return request(`/api/lectures/${lectureId}/recordings/${recordingId}/visualization-draft`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal,
  })
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) {
    let detail = `Request failed (${response.status})`
    try {
      const body = await response.json() as { detail?: unknown }
      if (typeof body.detail === 'string' && body.detail) detail = body.detail
      else if (Array.isArray(body.detail)) {
        const issues = body.detail.flatMap((issue) => {
          if (!issue || typeof issue !== 'object') return []
          const item = issue as { loc?: unknown[]; msg?: unknown }
          const field = item.loc?.slice(1).map(String).join('.')
          const message = typeof item.msg === 'string' ? item.msg : ''
          return message ? [`${field ? `${field}: ` : ''}${message}`] : []
        })
        if (issues.length) detail = `Request failed (${response.status}): ${issues.join('; ')}`
      }
    } catch {
      // Keep the HTTP status message if the server response is not JSON.
    }
    throw new Error(detail)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export async function getHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health')
  if (!response.ok) throw new Error(`Health check failed (${response.status})`)
  return response.json() as Promise<HealthResponse>
}

export function listLectures(): Promise<Lecture[]> {
  return request<Lecture[]>('/api/lectures')
}

export function getLecture(id: string): Promise<Lecture> {
  return request<Lecture>(`/api/lectures/${id}`)
}

export function getLecturePdfRevisionInfo(lectureId: string, sha256: string): Promise<PdfRevisionInfo> {
  return request<PdfRevisionInfo>(`/api/lectures/${lectureId}/pdf/revisions/${sha256}/info`)
}

export function createLecture(input: LectureInput): Promise<Lecture> {
  return request<Lecture>('/api/lectures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function updateLecture(id: string, input: Partial<Pick<Lecture, 'title' | 'subject' | 'lecturer' | 'slideCount'>>): Promise<Lecture> {
  return request<Lecture>(`/api/lectures/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function uploadLecturePdf(id: string, file: File): Promise<Lecture> {
  const body = new FormData()
  body.append('file', file)
  return request<Lecture>(`/api/lectures/${id}/pdf`, { method: 'POST', body })
}

export function getRecordingTranscript(lectureId: string, recordingId: string): Promise<RecordingTranscriptSegment[]> {
  return request<RecordingTranscriptSegment[]>(
    `/api/lectures/${lectureId}/recordings/${recordingId}/transcript`,
  )
}

export function updateTranscriptSegmentText(
  lectureId: string,
  recordingId: string,
  segmentId: string,
  text: string,
): Promise<RecordingTranscriptSegment> {
  return request<RecordingTranscriptSegment>(
    `/api/lectures/${lectureId}/recordings/${recordingId}/transcript/${segmentId}`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) },
  )
}

export type StudyArtifactUpdateInput = Partial<Omit<StudyArtifactFields, 'schemaVersion'>> & {
  expectedRevision: number
}

export function listStudyArtifacts(lectureId: string): Promise<StudyArtifact[]> {
  return request<StudyArtifact[]>(`/api/lectures/${lectureId}/study-artifacts`)
}

export function createStudyArtifact(lectureId: string, input: StudyArtifactFields): Promise<StudyArtifact> {
  return request<StudyArtifact>(`/api/lectures/${lectureId}/study-artifacts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
}

export function getStudyArtifact(lectureId: string, artifactId: string): Promise<StudyArtifact> {
  return request<StudyArtifact>(`/api/lectures/${lectureId}/study-artifacts/${artifactId}`)
}

export function updateStudyArtifact(
  lectureId: string,
  artifactId: string,
  input: StudyArtifactUpdateInput,
): Promise<StudyArtifact> {
  return request<StudyArtifact>(`/api/lectures/${lectureId}/study-artifacts/${artifactId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
}

export function deleteStudyArtifact(lectureId: string, artifactId: string, expectedRevision: number): Promise<void> {
  return request<void>(
    `/api/lectures/${lectureId}/study-artifacts/${artifactId}?expectedRevision=${expectedRevision}`,
    { method: 'DELETE' },
  )
}

export function listStudyArtifactVersions(lectureId: string, artifactId: string): Promise<StudyArtifactVersion[]> {
  return request<StudyArtifactVersion[]>(`/api/lectures/${lectureId}/study-artifacts/${artifactId}/versions`)
}

export function transcribeRecording(
  lectureId: string,
  recordingId: string,
  durationMs: number,
  audio: Blob,
  audioDurationMs?: number | null,
): Promise<RecordingTranscriptSegment[]> {
  const form = new FormData()
  form.append('durationMs', String(durationMs))
  if (audioDurationMs && Number.isFinite(audioDurationMs) && audioDurationMs > 0) {
    form.append('audioDurationMs', String(audioDurationMs))
  }
  form.append('audio', audio, `recording.${audioExtension(audio.type)}`)
  return request<RecordingTranscriptSegment[]>(
    `/api/lectures/${lectureId}/recordings/${recordingId}/transcript`,
    { method: 'POST', body: form },
  )
}

function audioExtension(mimeType: string): string {
  const mime = mimeType.split(';', 1)[0].toLowerCase()
  if (mime.includes('mp4')) return 'mp4'
  if (mime.includes('ogg')) return 'ogg'
  if (mime.includes('wav')) return 'wav'
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
  if (mime.includes('flac')) return 'flac'
  if (mime.includes('aac')) return 'aac'
  return 'webm'
}

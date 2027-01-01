export type LectureStatus = 'draft' | 'recording' | 'processing' | 'ready' | 'error'
export type PointerEventType = 'move' | 'click'

export interface Lecture {
  id: string
  title: string
  subject: string
  lecturer?: string
  slideCount: number
  duration: number
  status: LectureStatus
  createdAt: string
  pdfUrl?: string
  pdfSha256?: string | null
}

export interface Slide {
  id: string
  lectureId: string
  slideNumber: number
}

export interface PointerEvent {
  id: string
  lectureId: string
  timestamp: number
  slideId: string
  x: number
  y: number
  eventType: PointerEventType
}

export interface TranscriptSegment {
  id: string
  lectureId: string
  recordingId: string
  startTime: number
  endTime: number
  text: string
  originalText?: string | null
  slideId?: string
}

export interface Bookmark {
  id: string
  lectureId: string
  segmentId: string
  timestamp: number
  slideId?: string
  note?: string
  createdAt: string
}

export type StudyArtifactType = 'study_note' | 'visual_explanation'
export type StudyArtifactStatus = 'draft' | 'reviewed' | 'unavailable'
export type TranscriptSourceStatus = 'not_applicable' | 'verified' | 'changed' | 'missing'

export interface SourceRegion {
  /** Normalized coordinates relative to the full PDF page, with a top-left origin. */
  x: number
  y: number
  width: number
  height: number
}

export interface SourceTextExcerpt {
  sourceType: 'transcript' | 'pdf'
  text: string
  transcriptSegmentId?: string
  slideNumber?: number
  region?: SourceRegion
}

export interface TranscriptTextSnapshot {
  segmentId: string
  text: string
}

export interface StudyArtifactFields {
  schemaVersion: 1
  artifactType: StudyArtifactType
  title: string
  recordingId?: string | null
  transcriptSegmentIds: string[]
  transcriptSnapshots: TranscriptTextSnapshot[]
  pdfSha256: string
  slideNumbers: number[]
  sourceTextExcerpts: SourceTextExcerpt[]
  content: Record<string, unknown>
  status: StudyArtifactStatus
}

export interface StudyArtifact extends StudyArtifactFields {
  id: string
  lectureId: string
  revision: number
  savedStatus: StudyArtifactStatus
  createdAt: string
  updatedAt: string
  sourceIntegrity: {
    pdfRevision: 'verified' | 'unavailable'
    transcript: TranscriptSourceStatus
  }
}

export interface StudyArtifactVersion {
  revision: number
  snapshot: Record<string, unknown>
  createdAt: string
}

export type RecordingStatus = 'recording' | 'paused' | 'complete' | 'interrupted' | 'recovered' | 'error'
export type RecordedPointerType = 'move' | 'click'

export interface RecordingPointerEvent {
  sessionId?: string
  sequence?: number
  timestampMs: number
  slideNumber: number
  x: number
  y: number
  eventType: RecordedPointerType
}

export interface RecordingSlideChange {
  sessionId?: string
  sequence?: number
  timestampMs: number
  previousSlideNumber: number | null
  slideNumber: number
}

export interface RecordingSession {
  id: string
  lectureId: string
  createdAt: string
  durationMs: number
  status: RecordingStatus
  mimeType: string
  pdfRevisionHash?: string
  timelineMappingVersion?: number
  audio?: Blob
}

export interface RecordingEventBatch {
  key: string
  sessionId: string
  schemaVersion?: number
  pointerEvents: RecordingPointerEvent[]
  slideChanges: RecordingSlideChange[]
}

export interface RecordingSnapshot {
  session: RecordingSession
  pointerEvents: RecordingPointerEvent[]
  slideChanges: RecordingSlideChange[]
  eventIntegrity: RecordingEventIntegrity
}

export interface RecordingEventIntegrity {
  status: 'verified' | 'legacy' | 'invalid'
  schemaVersion: number | null
  issues: string[]
}

import type { RecordingEventBatch, RecordingPointerEvent, RecordingSession, RecordingSlideChange } from './contracts'
import { RecordingClock } from './recordingClock'
import { POINTER_SAMPLE_INTERVAL_MS, POINTER_SAMPLE_MIN_DISTANCE, PointerSampler } from './pointerCapture'

export interface RecordingPersistence {
  createSession(session: RecordingSession): Promise<void>
  appendChunk(sessionId: string, index: number, timestampMs: number, blob: Blob): Promise<void>
  listChunks(sessionId: string): Promise<{ index: number; blob: Blob }[]>
  appendEvents(batch: RecordingEventBatch): Promise<void>
  updateStatus(sessionId: string, status: RecordingSession['status'], durationMs: number): Promise<void>
  finish(sessionId: string, status: 'complete' | 'recovered', durationMs: number, audio: Blob): Promise<void>
}

export interface RecorderLike {
  state: RecordingState
  mimeType: string
  ondataavailable: ((event: BlobEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onstop: ((event: Event) => void) | null
  start(timeslice?: number): void
  pause(): void
  resume(): void
  stop(): void
}

export type RecordingState = 'inactive' | 'recording' | 'paused'
export type RecorderFactory = (stream: MediaStream, mimeType: string) => RecorderLike

export interface StopResult {
  sessionId: string
  durationMs: number
  audio: Blob
  saved: boolean
}

export class RecordingController {
  readonly clock: RecordingClock
  readonly sampler = new PointerSampler(POINTER_SAMPLE_INTERVAL_MS, POINTER_SAMPLE_MIN_DISTANCE)
  sessionId: string | null = null
  currentSlide = 1
  error = ''
  private recorder: RecorderLike | null = null
  private session: RecordingSession | null = null
  private chunkIndex = 0
  private batchIndex = 0
  private fallbackChunks: { index: number; blob: Blob }[] = []
  private pendingPointers: RecordingPointerEvent[] = []
  private pendingSlides: RecordingSlideChange[] = []
  private writes = new Set<Promise<void>>()
  private resolveStopped: ((result: StopResult) => void) | null = null
  private stopPromise: Promise<StopResult> | null = null
  private completionPromise: Promise<void> | null = null
  private recordedSlide = 1
  private eventSequence = 0

  constructor(
    private readonly persistence: RecordingPersistence,
    private readonly makeRecorder: RecorderFactory = createBrowserRecorder,
    now: () => number = () => performance.now(),
    private readonly onRecorderError?: (message: string) => void,
  ) {
    this.clock = new RecordingClock(now)
  }

  async start(lectureId: string, stream: MediaStream, slideNumber: number, mimeType = '', pdfRevisionHash?: string): Promise<void> {
    if (this.sessionId) throw new Error('This recording session has already started')
    const id = crypto.randomUUID()
    const recorder = this.makeRecorder(stream, mimeType)
    const session: RecordingSession = {
      id,
      lectureId,
      createdAt: new Date().toISOString(),
      durationMs: 0,
      status: 'recording',
      mimeType: recorder.mimeType || mimeType || 'audio/webm',
      ...(pdfRevisionHash ? { pdfRevisionHash } : {}),
      timelineMappingVersion: 1,
    }
    await this.persistence.createSession(session)
    this.sessionId = id
    this.session = session
    this.recorder = recorder
    this.currentSlide = slideNumber
    this.recordedSlide = slideNumber
    this.eventSequence = 0
    this.fallbackChunks = []
    recorder.ondataavailable = (event) => {
      if (!event.data?.size) return
      const index = this.chunkIndex++
      const write = this.persistence.appendChunk(id, index, this.clock.elapsedMs(), event.data).catch((error: unknown) => {
        this.fallbackChunks.push({ index, blob: event.data })
        throw error instanceof Error ? error : new Error('An audio chunk could not be saved locally.')
      })
      this.trackWrite(write)
    }
    recorder.onerror = () => {
      this.error = 'The browser reported an audio recording error.'
      this.onRecorderError?.(this.error)
    }
    recorder.onstop = () => {
      const endedUnexpectedly = this.stopPromise === null
      if (endedUnexpectedly) this.onRecorderError?.('The browser stopped audio capture unexpectedly. The recording is being finalized now.')
      this.ensureStopPromise()
      void this.completeStop()
    }
    try {
      recorder.start(1000)
      this.clock.start()
    } catch (error) {
      session.status = 'error'
      await this.persistence.updateStatus(id, 'error', 0).catch(() => undefined)
      throw error
    }
    this.addSlideChange(null, slideNumber, 0)
    await this.flushEvents().catch((error: unknown) => {
      this.error = error instanceof Error ? error.message : 'Slide state could not be saved locally.'
    })
  }

  pause(): void {
    if (!this.recorder || this.recorder.state !== 'recording') return
    this.recorder.pause()
    this.clock.pause()
    if (this.session) this.session.status = 'paused'
    this.trackWrite(this.persistStatus())
  }

  resume(displayedSlide = this.currentSlide): void {
    if (!this.recorder || this.recorder.state !== 'paused') return
    this.recorder.resume()
    this.clock.resume()
    if (this.session) this.session.status = 'recording'
    this.currentSlide = displayedSlide
    if (this.recordedSlide !== displayedSlide) {
      this.addSlideChange(this.recordedSlide, displayedSlide, this.clock.elapsedMs())
      this.recordedSlide = displayedSlide
      this.trackWrite(this.flushEvents())
    }
    this.trackWrite(this.persistStatus())
  }

  setDisplayedSlide(slideNumber: number): void {
    if (slideNumber === this.currentSlide) return
    this.currentSlide = slideNumber
    if (!this.clock.isRunning) return
    this.addSlideChange(this.recordedSlide, slideNumber, this.clock.elapsedMs())
    this.recordedSlide = slideNumber
    if (this.pendingSlides.length >= 5) this.trackWrite(this.flushEvents())
  }

  recordPointer(x: number, y: number, eventType: 'move' | 'click'): void {
    if (!this.sessionId || !this.clock.isRunning) return
    const timestampMs = this.clock.elapsedMs()
    if (!this.sampler.shouldRecord(timestampMs, x, y, eventType)) return
    this.pendingPointers.push({ sessionId: this.sessionId, sequence: this.eventSequence++, timestampMs, slideNumber: this.currentSlide, x, y, eventType })
    if (this.pendingPointers.length >= 20) this.trackWrite(this.flushEvents())
  }

  async tick(): Promise<void> {
    if (!this.sessionId || !this.session) return
    await this.flushEvents()
    await this.persistence.updateStatus(this.sessionId, this.session.status, this.clock.elapsedMs())
  }

  async stop(): Promise<StopResult | null> {
    if (!this.recorder || !this.sessionId) return null
    const stopped = this.ensureStopPromise()
    if (this.recorder.state === 'inactive') {
      void this.completeStop()
    } else {
      try {
        this.recorder.stop()
      } catch (error) {
        this.error = error instanceof Error ? error.message : 'The browser could not stop the audio recorder.'
        void this.completeStop()
      }
    }
    return stopped
  }

  private addSlideChange(previousSlideNumber: number | null, slideNumber: number, timestampMs: number): void {
    if (!this.sessionId) return
    this.pendingSlides.push({ sessionId: this.sessionId, sequence: this.eventSequence++, timestampMs, previousSlideNumber, slideNumber })
  }

  private trackWrite(write: Promise<unknown>): void {
    let tracked: Promise<void>
    tracked = write.catch((error: unknown) => {
      this.error = error instanceof Error ? error.message : 'Local recording storage failed.'
    }).then(() => { this.writes.delete(tracked) })
    this.writes.add(tracked)
  }

  private async flushEvents(): Promise<void> {
    if (!this.sessionId || (this.pendingPointers.length === 0 && this.pendingSlides.length === 0)) return
    const batch: RecordingEventBatch = {
      key: `${this.sessionId}:${this.batchIndex++}`,
      sessionId: this.sessionId,
      schemaVersion: 2,
      pointerEvents: this.pendingPointers,
      slideChanges: this.pendingSlides,
    }
    this.pendingPointers = []
    this.pendingSlides = []
    await this.persistence.appendEvents(batch)
  }

  private async persistStatus(): Promise<void> {
    if (!this.sessionId || !this.session) return
    await this.persistence.updateStatus(this.sessionId, this.session.status, this.clock.elapsedMs())
  }

  private ensureStopPromise(): Promise<StopResult> {
    if (this.stopPromise) return this.stopPromise
    if (!this.session || !this.sessionId) throw new Error('No recording session is active')
    const durationMs = this.clock.stop()
    this.session.durationMs = durationMs
    this.session.status = 'complete'
    const sessionId = this.sessionId
    this.stopPromise = new Promise((resolve) => {
      this.resolveStopped = (result) => resolve({ ...result, sessionId, durationMs })
    })
    return this.stopPromise
  }

  private completeStop(): Promise<void> {
    if (this.completionPromise) return this.completionPromise
    this.completionPromise = this.finalizeStop()
    return this.completionPromise
  }

  private async finalizeStop(): Promise<void> {
    const sessionId = this.sessionId
    if (!sessionId) return
    let saved = false
    let audio = new Blob([], { type: this.session?.mimeType })
    try {
      await this.flushEvents()
      await Promise.all([...this.writes])
      const storedChunks = await this.persistence.listChunks(sessionId)
      const chunks = [...storedChunks, ...this.fallbackChunks].sort((a, b) => a.index - b.index)
      audio = new Blob(chunks.map((chunk) => chunk.blob), { type: this.session?.mimeType })
      if (audio.size === 0) throw new Error('The browser did not produce any audio data for this recording.')
      await this.persistence.finish(sessionId, 'complete', this.clock.elapsedMs(), audio)
      saved = this.error.length === 0
      this.resolveStopped?.({ sessionId, durationMs: this.clock.elapsedMs(), audio, saved })
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'The recording could not be fully saved on this device.'
      if (audio.size === 0 && this.fallbackChunks.length > 0) {
        const chunks = [...this.fallbackChunks].sort((a, b) => a.index - b.index)
        audio = new Blob(chunks.map((chunk) => chunk.blob), { type: this.session?.mimeType })
      }
      this.resolveStopped?.({ sessionId, durationMs: this.clock.elapsedMs(), audio, saved })
    }
  }
}

export function supportedAudioMimeType(isSupported?: (mimeType: string) => boolean): string {
  const check = isSupported ?? (typeof MediaRecorder === 'undefined' ? () => false : (mimeType: string) => MediaRecorder.isTypeSupported(mimeType))
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(check) ?? ''
}

function createBrowserRecorder(stream: MediaStream, mimeType: string): MediaRecorder {
  if (!('MediaRecorder' in window)) throw new Error('This browser does not support microphone recording.')
  return new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
}

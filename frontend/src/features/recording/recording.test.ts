import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import type { RecordingEventBatch, RecordingSession } from './contracts'
import { RecordingController, supportedAudioMimeType } from './recordingController'
import type { RecordingPersistence, RecorderLike } from './recordingController'
import { RecordingClock } from './recordingClock'
import { audioTimeToEventTime, eventTimeToAudioTime } from './audioEventTimeline'
import { normalizePointer, PointerSampler } from './pointerCapture'
import { requestMicrophone } from './microphone'
import { LocalRecordingStore } from './localRecordingStore'
import { getRecordingTranscript, transcribeRecording, updateTranscriptSegmentText } from '../../services/api'

class MemoryRecordingStore implements RecordingPersistence {
  sessions: RecordingSession[] = []
  chunks: { index: number; timestampMs: number; blob: Blob }[] = []
  batches: RecordingEventBatch[] = []
  failFinish = false

  async createSession(session: RecordingSession) { this.sessions.push(session) }
  async appendChunk(_sessionId: string, index: number, timestampMs: number, blob: Blob) { this.chunks.push({ index, timestampMs, blob }) }
  async listChunks() { return this.chunks.map(({ index, blob }) => ({ index, blob })) }
  async appendEvents(batch: RecordingEventBatch) { this.batches.push(batch) }
  async updateStatus(sessionId: string, status: RecordingSession['status'], durationMs: number) {
    const session = this.sessions.find((item) => item.id === sessionId)
    if (session) Object.assign(session, { status, durationMs })
  }
  async finish(sessionId: string, status: 'complete' | 'recovered', durationMs: number, audio: Blob) {
    if (this.failFinish) throw new Error('test storage failure')
    const session = this.sessions.find((item) => item.id === sessionId)
    if (session) Object.assign(session, { status, durationMs, audio })
  }
}

class FakeRecorder implements RecorderLike {
  state: RecorderLike['state'] = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: RecorderLike['ondataavailable'] = null
  onerror: RecorderLike['onerror'] = null
  onstop: RecorderLike['onstop'] = null

  start() { this.state = 'recording' }
  pause() { this.state = 'paused' }
  resume() { this.state = 'recording' }
  stop() {
    this.ondataavailable?.({ data: new Blob(['recorded audio']) } as BlobEvent)
    this.state = 'inactive'
    this.onstop?.(new Event('stop'))
  }
}

describe('recording timeline and capture', () => {
  it('removes paused wall time from the monotonic recording clock', () => {
    let now = 100
    const clock = new RecordingClock(() => now)
    clock.start()
    now = 1100
    expect(clock.elapsedMs()).toBe(1000)
    clock.pause()
    now = 6100
    expect(clock.elapsedMs()).toBe(1000)
    clock.resume()
    now = 7100
    expect(clock.elapsedMs()).toBe(2000)
    expect(clock.stop()).toBe(2000)
  })

  it('uses the same active clock for start, slide changes, pointers, pause, and resume', async () => {
    let now = 0
    const store = new MemoryRecordingStore()
    const recorder = new FakeRecorder()
    const controller = new RecordingController(store, () => recorder, () => now)

    await controller.start('lecture-1', {} as MediaStream, 3, 'audio/webm', 'a'.repeat(64))
    now = 1000
    controller.recordPointer(0.25, 0.5, 'move')
    controller.pause()
    now = 6000
    controller.resume(4)
    now = 7000
    controller.recordPointer(0.8, 0.25, 'click')
    const result = await controller.stop()

    expect(result?.durationMs).toBe(2000)
    expect(result?.saved).toBe(true)
    expect(result?.audio.size).toBeGreaterThan(0)
    expect(store.chunks.map((chunk) => chunk.timestampMs)).toEqual([2000])
    expect(store.sessions[0].status).toBe('complete')
    expect(store.sessions[0].durationMs).toBe(2000)
    expect(store.sessions[0].pdfRevisionHash).toBe('a'.repeat(64))
    expect(store.sessions[0].timelineMappingVersion).toBe(1)
    expect(store.batches.every((batch) => batch.schemaVersion === 2)).toBe(true)
    const pointers = store.batches.flatMap((batch) => batch.pointerEvents)
    const slides = store.batches.flatMap((batch) => batch.slideChanges)
    expect(pointers.map((event) => [event.timestampMs, event.slideNumber, event.eventType])).toEqual([
      [1000, 3, 'move'],
      [2000, 4, 'click'],
    ])
    expect(slides.map((event) => [event.timestampMs, event.previousSlideNumber, event.slideNumber])).toEqual([
      [0, null, 3],
      [1000, 3, 4],
    ])
    expect([...pointers, ...slides].every((event) => event.sessionId === store.sessions[0].id && Number.isInteger(event.sequence))).toBe(true)
  })

  it('finalizes an unexpected recorder stop and returns the same saved result to later stop calls', async () => {
    const store = new MemoryRecordingStore()
    const recorder = new FakeRecorder()
    let now = 0
    const controller = new RecordingController(store, () => recorder, () => now)
    await controller.start('lecture-1', {} as MediaStream, 1, 'audio/webm', 'b'.repeat(64))
    now = 900
    recorder.ondataavailable?.({ data: new Blob(['audio chunk']) } as BlobEvent)
    recorder.state = 'inactive'
    recorder.onstop?.(new Event('stop'))

    const first = await controller.stop()
    const second = await controller.stop()

    expect(first?.saved).toBe(true)
    expect(second).toEqual(first)
    expect(store.sessions[0].status).toBe('complete')
    expect(store.sessions[0].audio?.size).toBeGreaterThan(0)
  })

  it('excludes several pause intervals from the event clock', () => {
    let now = 0
    const clock = new RecordingClock(() => now)
    clock.start()
    now = 1000
    clock.pause()
    now = 5000
    clock.resume()
    now = 6200
    clock.pause()
    now = 9000
    clock.resume()
    now = 11000
    expect(clock.stop()).toBe(4200)
  })

  it('maps audio time to event time using measured endpoints and maps seeks back', () => {
    const mapping = { audioDurationMs: 9800, eventDurationMs: 10000 }
    expect(audioTimeToEventTime(4900, mapping)).toBe(5000)
    expect(audioTimeToEventTime(9800, mapping)).toBe(10000)
    expect(eventTimeToAudioTime(5000, mapping)).toBe(4900)
    expect(eventTimeToAudioTime(12000, mapping)).toBe(9800)
  })

  it('falls back to the existing identity timeline when encoded duration is unavailable', () => {
    expect(audioTimeToEventTime(2500, { audioDurationMs: 0, eventDurationMs: 5000 })).toBe(2500)
    expect(eventTimeToAudioTime(2500, { audioDurationMs: 0, eventDurationMs: 5000 })).toBe(2500)
  })

  it('samples actual moves at a controlled interval while keeping clicks immediate', () => {
    const sampler = new PointerSampler(100, 0.003)
    expect(sampler.shouldRecord(0, 0.2, 0.2, 'move')).toBe(true)
    expect(sampler.shouldRecord(40, 0.4, 0.2, 'move')).toBe(false)
    expect(sampler.shouldRecord(50, 0.4, 0.2, 'click')).toBe(true)
    expect(sampler.shouldRecord(70, 0.5, 0.2, 'move')).toBe(false)
    expect(sampler.shouldRecord(160, 0.5, 0.2, 'move')).toBe(true)
  })

  it('uses the 50 ms default sampling interval and movement threshold', () => {
    const sampler = new PointerSampler()
    expect(sampler.shouldRecord(0, 0.2, 0.2, 'move')).toBe(true)
    expect(sampler.shouldRecord(49, 0.4, 0.2, 'move')).toBe(false)
    expect(sampler.shouldRecord(50, 0.201, 0.2, 'move')).toBe(false)
    expect(sampler.shouldRecord(50, 0.203, 0.2, 'move')).toBe(true)
  })

  it('normalizes against the rendered slide bounds and rejects outside points', () => {
    const slide = { left: 100, top: 50, width: 800, height: 450 }
    expect(normalizePointer(100, 50, slide)).toEqual({ x: 0, y: 0 })
    expect(normalizePointer(900, 500, slide)).toEqual({ x: 1, y: 1 })
    expect(normalizePointer(99, 200, slide)).toBeNull()
    expect(normalizePointer(120, 80, { ...slide, width: 0 })).toBeNull()
  })
})

describe('microphone permission handling', () => {
  it('returns a stream from the selected microphone', async () => {
    let received: MediaStreamConstraints | undefined
    const stream = {} as MediaStream
    const mediaDevices = {
      enumerateDevices: async () => [],
      getUserMedia: async (constraints: MediaStreamConstraints) => { received = constraints; return stream },
    }
    await expect(requestMicrophone(mediaDevices, 'device-2')).resolves.toBe(stream)
    expect(received).toEqual({ audio: { deviceId: { exact: 'device-2' } } })
  })

  it('explains permission denial without relying on a real microphone', async () => {
    const mediaDevices = {
      enumerateDevices: async () => [],
      getUserMedia: async () => { throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' }) },
    }
    await expect(requestMicrophone(mediaDevices)).rejects.toMatchObject({
      problem: 'permission-denied',
    })
  })

  it('explains when a selected microphone is no longer available', async () => {
    const mediaDevices = {
      enumerateDevices: async () => [],
      getUserMedia: async () => { throw Object.assign(new Error('missing'), { name: 'NotFoundError' }) },
    }
    await expect(requestMicrophone(mediaDevices, 'missing-device')).rejects.toMatchObject({ problem: 'not-found' })
  })

  it('uses the default recorder format when a browser has no preferred codec', () => {
    expect(supportedAudioMimeType(() => false)).toBe('')
  })

  it('returns the captured audio when final local persistence fails', async () => {
    let now = 0
    const store = new MemoryRecordingStore()
    const recorder = new FakeRecorder()
    const controller = new RecordingController(store, () => recorder, () => now)
    await controller.start('lecture-storage', {} as MediaStream, 1, 'audio/webm')
    now = 1200
    store.failFinish = true

    const result = await controller.stop()

    expect(result?.saved).toBe(false)
    expect(result?.audio.size).toBeGreaterThan(0)
    expect(controller.error).toContain('test storage failure')
  })

  it('surfaces a MediaRecorder error and keeps any chunks available at stop', async () => {
    let now = 0
    const store = new MemoryRecordingStore()
    const recorder = new FakeRecorder()
    const controller = new RecordingController(store, () => recorder, () => now)
    await controller.start('lecture-recorder-error', {} as MediaStream, 1, 'audio/webm')
    now = 900
    recorder.onerror?.({} as ErrorEvent)

    const result = await controller.stop()

    expect(controller.error).toBe('The browser reported an audio recording error.')
    expect(result?.saved).toBe(false)
    expect(result?.audio.size).toBeGreaterThan(0)
  })
})

describe('local recording recovery', () => {
  it('recovers persisted audio chunks and event batches after an interrupted session', async () => {
    const store = new LocalRecordingStore()
    const sessionId = crypto.randomUUID()
    const lectureId = crypto.randomUUID()
    await store.createSession({
      id: sessionId,
      lectureId,
      createdAt: new Date().toISOString(),
      durationMs: 1200,
      status: 'recording',
      mimeType: 'audio/webm',
    })
    await store.appendChunk(sessionId, 0, 900, new Blob(['audio-part']))
    await store.appendEvents({
      key: `${sessionId}:0`,
      sessionId,
      pointerEvents: [{ timestampMs: 500, slideNumber: 2, x: 0.4, y: 0.6, eventType: 'click' }],
      slideChanges: [{ timestampMs: 0, previousSlideNumber: null, slideNumber: 2 }],
    })

    const interrupted = await store.interruptOpenSessions(lectureId)
    expect(interrupted).toHaveLength(1)
    const recovered = await store.recover(sessionId)
    const snapshot = await store.snapshot(sessionId)
    expect(recovered.status).toBe('recovered')
    expect(recovered.audio?.size).toBe(10)
    expect(snapshot?.pointerEvents[0]).toMatchObject({ timestampMs: 500, slideNumber: 2 })
    expect(snapshot?.slideChanges[0]).toMatchObject({ timestampMs: 0, slideNumber: 2 })
    expect(snapshot?.eventIntegrity.status).toBe('legacy')
    expect(await store.listChunks(sessionId)).toHaveLength(0)
    await store.remove(sessionId)
    store.close()
  })

  it('does not mark a session recovered when no usable audio chunks were saved', async () => {
    const store = new LocalRecordingStore()
    const sessionId = crypto.randomUUID()
    const lectureId = crypto.randomUUID()
    await store.createSession({
      id: sessionId,
      lectureId,
      createdAt: new Date().toISOString(),
      durationMs: 1200,
      status: 'recording',
      mimeType: 'audio/webm',
    })
    await store.appendChunk(sessionId, 0, 1000, new Blob())
    await store.interruptOpenSessions(lectureId)

    await expect(store.recover(sessionId)).rejects.toThrow('No saved audio chunks were found')
    expect((await store.snapshot(sessionId))?.session.status).toBe('interrupted')
    expect(await store.getAudio(sessionId)).toBeNull()
    store.close()
  })
})

describe('recording transcript API', () => {
  it('sends an explicit local transcription request with duration and original audio', async () => {
    let requestUrl = ''
    let requestInit: RequestInit | undefined
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      requestUrl = url
      requestInit = init
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    try {
      const audio = new Blob(['recording'], { type: 'audio/webm;codecs=opus' })
      await transcribeRecording('lecture-1', 'session-1', 8200.5, audio)
      const body = requestInit?.body as FormData
      expect(requestUrl).toBe('/api/lectures/lecture-1/recordings/session-1/transcript')
      expect(requestInit?.method).toBe('POST')
      expect(body.get('durationMs')).toBe('8200.5')
      expect(body.get('audioDurationMs')).toBeNull()
      expect((body.get('audio') as File).name).toBe('recording.webm')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('includes encoded media duration when the browser can read it', async () => {
    let requestInit: RequestInit | undefined
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      requestInit = init
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    try {
      await transcribeRecording('lecture-1', 'session-1', 8200, new Blob(['recording'], { type: 'audio/webm' }), 8100)
      expect((requestInit?.body as FormData).get('durationMs')).toBe('8200')
      expect((requestInit?.body as FormData).get('audioDurationMs')).toBe('8100')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('loads stored segments and surfaces backend errors for retry states', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify([
      { id: 'segment-1', lectureId: 'lecture-1', recordingId: 'session-1', startTime: 1.25, endTime: 2, text: 'A transcript segment.' },
    ]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    try {
      await expect(getRecordingTranscript('lecture-1', 'session-1')).resolves.toMatchObject([
        { startTime: 1.25, endTime: 2, text: 'A transcript segment.' },
      ])
    } finally {
      vi.unstubAllGlobals()
    }

    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ detail: 'The local model is unavailable.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }))
    try {
      await expect(getRecordingTranscript('lecture-1', 'session-1')).rejects.toThrow('The local model is unavailable.')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('saves corrected text through the segment API without changing identity or timestamps', async () => {
    let requestUrl = ''
    let requestInit: RequestInit | undefined
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      requestUrl = url
      requestInit = init
      return new Response(JSON.stringify({
        id: 'segment-1', lectureId: 'lecture-1', recordingId: 'session-1', startTime: 1.25, endTime: 2,
        text: 'Corrected speech.', originalText: 'Recognized speech.',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    try {
      const saved = await updateTranscriptSegmentText('lecture-1', 'session-1', 'segment-1', 'Corrected speech.')
      expect(requestUrl).toBe('/api/lectures/lecture-1/recordings/session-1/transcript/segment-1')
      expect(requestInit?.method).toBe('PATCH')
      expect(JSON.parse(String(requestInit?.body))).toEqual({ text: 'Corrected speech.' })
      expect(saved).toMatchObject({ id: 'segment-1', startTime: 1.25, endTime: 2, originalText: 'Recognized speech.' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('formats FastAPI validation details instead of an object string', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
      detail: [{ loc: ['body', 'durationMs'], msg: 'Input should be greater than 0' }],
    }), { status: 422, headers: { 'Content-Type': 'application/json' } }))
    try {
      await expect(transcribeRecording('lecture-1', 'session-1', 0, new Blob(['audio'], { type: 'audio/webm' })))
        .rejects.toThrow('durationMs: Input should be greater than 0')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

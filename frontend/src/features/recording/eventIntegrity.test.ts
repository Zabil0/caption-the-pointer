import { describe, expect, it } from 'vitest'
import { inspectRecordingEvents } from './eventIntegrity'
import type { RecordingEventBatch } from './contracts'

const sessionId = 'recording-1'

function batch(pointerEvents: RecordingEventBatch['pointerEvents'], slideChanges: RecordingEventBatch['slideChanges']): RecordingEventBatch {
  return { key: `${sessionId}:0`, sessionId, schemaVersion: 2, pointerEvents, slideChanges }
}

describe('recorded event integrity', () => {
  it('accepts a versioned, ordered batch associated with the recording', () => {
    const data = batch(
      [{ sessionId, sequence: 1, timestampMs: 200, slideNumber: 1, x: 0.4, y: 0.5, eventType: 'move' }],
      [{ sessionId, sequence: 0, timestampMs: 0, previousSlideNumber: null, slideNumber: 1 }],
    )
    expect(inspectRecordingEvents(sessionId, [data], data.pointerEvents, data.slideChanges)).toMatchObject({
      status: 'verified',
      schemaVersion: 2,
      issues: [],
    })
  })

  it('keeps unversioned existing event batches compatible but marks them legacy', () => {
    const legacy: RecordingEventBatch = {
      key: `${sessionId}:0`,
      sessionId,
      pointerEvents: [{ timestampMs: 200, slideNumber: 1, x: 0.4, y: 0.5, eventType: 'move' }],
      slideChanges: [],
    }
    expect(inspectRecordingEvents(sessionId, [legacy], legacy.pointerEvents, legacy.slideChanges).status).toBe('legacy')
  })

  it('detects missing or duplicate sequence values', () => {
    const data = batch(
      [
        { sessionId, sequence: 2, timestampMs: 200, slideNumber: 1, x: 0.4, y: 0.5, eventType: 'move' },
        { sessionId, sequence: 2, timestampMs: 300, slideNumber: 1, x: 0.5, y: 0.5, eventType: 'click' },
      ],
      [{ sessionId, sequence: 0, timestampMs: 0, previousSlideNumber: null, slideNumber: 1 }],
    )
    expect(inspectRecordingEvents(sessionId, [data], data.pointerEvents, data.slideChanges)).toMatchObject({
      status: 'invalid',
      issues: ['The event sequence contains a missing or duplicate event.'],
    })
  })

  it('detects event data attached to another session', () => {
    const data = batch([], [{ sessionId: 'other-recording', sequence: 0, timestampMs: 0, previousSlideNumber: null, slideNumber: 1 }])
    expect(inspectRecordingEvents(sessionId, [data], data.pointerEvents, data.slideChanges).status).toBe('invalid')
  })
})

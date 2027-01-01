import { describe, expect, it } from 'vitest'
import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import type { TranscriptSegment } from '../../types/contracts'
import { clampSeekTarget, getPlaybackFrame } from './synchronization'

const slides: RecordingSlideChange[] = [
  { timestampMs: 0, previousSlideNumber: null, slideNumber: 1 },
  { timestampMs: 2400, previousSlideNumber: 1, slideNumber: 2 },
]
const pointers: RecordingPointerEvent[] = [
  { timestampMs: 850, slideNumber: 1, x: 0.2, y: 0.4, eventType: 'move' },
  { timestampMs: 1000, slideNumber: 1, x: 0.32, y: 0.41, eventType: 'click' },
  { timestampMs: 1120, slideNumber: 1, x: 0.5, y: 0.45, eventType: 'move' },
  { timestampMs: 2600, slideNumber: 2, x: 0.7, y: 0.3, eventType: 'move' },
]
const transcript: TranscriptSegment[] = [
  { id: 'segment-a', lectureId: 'lecture', recordingId: 'recording', startTime: 0.5, endTime: 1.8, text: 'First thought.' },
  { id: 'segment-b', lectureId: 'lecture', recordingId: 'recording', startTime: 2, endTime: 3.2, text: 'Next thought.' },
]

describe('recorded playback synchronization', () => {
  it('clamps a user seek to the playable duration', () => {
    expect(clampSeekTarget(7.25, 30)).toBe(7.25)
    expect(clampSeekTarget(-1, 30)).toBe(0)
    expect(clampSeekTarget(45, 30)).toBe(30)
  })

  it('selects the recorded slide at the exact slide-change boundary', () => {
    expect(getPlaybackFrame(2399, slides, [], [], 1).slideNumber).toBe(1)
    expect(getPlaybackFrame(2400, slides, [], [], 1).slideNumber).toBe(2)
  })

  it('highlights only the transcript segment covering the current time', () => {
    expect(getPlaybackFrame(750, slides, [], transcript).activeTranscriptId).toBe('segment-a')
    expect(getPlaybackFrame(1800, slides, [], transcript).activeTranscriptId).toBeNull()
    expect(getPlaybackFrame(2200, slides, [], transcript).activeTranscriptId).toBe('segment-b')
  })

  it('seeks directly to the target slide, sentence, and recorded pointer events', () => {
    const frame = getPlaybackFrame(2700, slides, pointers, transcript)
    expect(frame).toMatchObject({ slideNumber: 2, activeTranscriptId: 'segment-b' })
    expect(frame.activePointer).toEqual(pointers[3])
    expect(frame.pointerTrail).toEqual([pointers[3]])
  })

  it('returns only captured movement points and the actual click window without interpolation', () => {
    const frame = getPlaybackFrame(1200, slides, pointers, transcript)
    expect(frame.pointerTrail).toEqual([pointers[0], pointers[2]])
    expect(frame.activePointer).toEqual(pointers[2])
    expect(frame.activeClick).toEqual(pointers[1])
    expect(frame.activeClick).not.toEqual(frame.activePointer)
    expect(frame.pointerTrail.some((event) => event.x === 0.32)).toBe(false)
  })

  it('shows no pointer when the current slide has no recent captured events', () => {
    const frame = getPlaybackFrame(2200, slides, pointers, transcript)
    expect(frame.slideNumber).toBe(1)
    expect(frame.activePointer).toBeNull()
    expect(frame.activeClick).toBeNull()
    expect(frame.pointerTrail).toEqual([])
  })
})

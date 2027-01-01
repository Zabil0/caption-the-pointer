import { describe, expect, it } from 'vitest'
import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import type { TranscriptSegment } from '../../types/contracts'
import { audioTimeToEventTime, eventTimeToAudioTime } from '../recording/audioEventTimeline'
import { getPlaybackFrame } from './synchronization'
import {
  getPointerActivityIntervals,
  getSlideSeekTarget,
  getSlideTransitionMarkers,
  getTimelinePercent,
  getTimelineSeekTarget,
  getTranscriptSeekTarget,
  getVerifiedTimelineEvents,
} from './studyTimeline'

const transcript: TranscriptSegment = {
  id: 'seg-1', lectureId: 'lecture', recordingId: 'recording', startTime: 3.2, endTime: 4.7, text: 'A transcript segment',
}
const slides: RecordingSlideChange[] = [
  { timestampMs: 0, previousSlideNumber: null, slideNumber: 1 },
  { timestampMs: 4200, previousSlideNumber: 1, slideNumber: 2 },
  { timestampMs: 8200, previousSlideNumber: 2, slideNumber: 2 },
  { timestampMs: 9100, previousSlideNumber: 2, slideNumber: 3 },
]
const pointers: RecordingPointerEvent[] = [
  { timestampMs: 100, slideNumber: 1, x: .1, y: .2, eventType: 'move' },
  { timestampMs: 180, slideNumber: 1, x: .2, y: .2, eventType: 'move' },
  { timestampMs: 800, slideNumber: 1, x: .3, y: .2, eventType: 'click' },
  { timestampMs: 900, slideNumber: 2, x: .4, y: .2, eventType: 'move' },
  { timestampMs: 1400, slideNumber: 2, x: .5, y: .2, eventType: 'move' },
]

describe('study timeline positioning and navigation', () => {
  it('positions times within the lecture and keeps values inside its bounds', () => {
    expect(getTimelinePercent(25, 100)).toBe(25)
    expect(getTimelinePercent(-5, 100)).toBe(0)
    expect(getTimelinePercent(120, 100)).toBe(100)
    expect(getTimelinePercent(3, 0)).toBe(0)
  })

  it('uses mapped transcript timestamps for segment navigation', () => {
    const corrected = { ...transcript, text: 'Corrected words.' }
    expect(getTranscriptSeekTarget(corrected, 20)).toBe(3.2)
    expect(getTranscriptSeekTarget({ ...corrected, startTime: 30 }, 20)).toBe(20)
    expect(getPlaybackFrame(3200, [], [], [corrected]).activeTranscriptId).toBe(corrected.id)
  })

  it('marks only actual slide transitions and seeks to their recorded time', () => {
    const markers = getSlideTransitionMarkers(slides)
    expect(markers.map((slide) => slide.slideNumber)).toEqual([2, 3])
    expect(getSlideSeekTarget(markers[0], 20)).toBe(4.2)
  })

  it('hides slide and pointer markers when the PDF revision is unverified while retaining transcript time', () => {
    const hidden = getVerifiedTimelineEvents(false, slides, pointers)
    expect(hidden).toEqual({ slideChanges: [], pointerEvents: [] })
    expect(getTranscriptSeekTarget({ ...transcript, text: 'Corrected words.' }, 20)).toBe(3.2)
    expect(getTimelinePercent(3.2, 20)).toBe(16)
    expect(getVerifiedTimelineEvents(true, slides, pointers)).toEqual({ slideChanges: slides, pointerEvents: pointers })
  })

  it('marks only intervals bounded by adjacent recorded pointer samples', () => {
    expect(getPointerActivityIntervals(pointers, 2000)).toEqual([
      { startMs: 100, endMs: 180, slideNumber: 1 },
      { startMs: 800, endMs: 800, slideNumber: 1 },
      { startMs: 900, endMs: 900, slideNumber: 2 },
      { startMs: 1400, endMs: 1400, slideNumber: 2 },
    ])
    expect(getPointerActivityIntervals([], 2000)).toEqual([])
    expect(getPointerActivityIntervals(pointers, 50)).toEqual([])
  })

  it('seeks to a timeline position and round-trips through Stage 2 audio mapping', () => {
    const mapping = { audioDurationMs: 9800, eventDurationMs: 10000 }
    const eventTimeMs = getTimelineSeekTarget(.5, 10) * 1000
    expect(eventTimeMs).toBe(5000)
    const audioTimeMs = eventTimeToAudioTime(eventTimeMs, mapping)
    expect(audioTimeToEventTime(audioTimeMs, mapping)).toBeCloseTo(eventTimeMs)
  })

  it('resolves transcript selection to the matching slide, highlight, and captured pointer frame', () => {
    const segment = { ...transcript, startTime: 4.3, endTime: 4.9 }
    const point: RecordingPointerEvent = { timestampMs: 4250, slideNumber: 2, x: .6, y: .4, eventType: 'move' }
    const seekTime = getTranscriptSeekTarget(segment, 20)
    const frame = getPlaybackFrame(seekTime * 1000, slides, [point], [segment])
    expect(frame).toMatchObject({ slideNumber: 2, activeTranscriptId: 'seg-1', activePointer: point })
  })

  it('keeps playhead positioning based on lecture time, including after a playback-rate change', () => {
    // The browser rate changes how quickly currentTime advances; the visual position remains time/duration.
    expect(getTimelinePercent(2, 20)).toBe(10)
    expect(getTimelinePercent(4, 20)).toBe(20)
  })
})

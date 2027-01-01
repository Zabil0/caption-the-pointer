import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import type { TranscriptSegment } from '../../types/contracts'

export interface PlaybackFrame {
  timestampMs: number
  slideNumber: number
  activeTranscriptId: string | null
  activePointer: RecordingPointerEvent | null
  activeClick: RecordingPointerEvent | null
  pointerTrail: RecordingPointerEvent[]
}

const POINTER_TRAIL_MS = 900
const CLICK_HIGHLIGHT_MS = 450

export function clampSeekTarget(targetSeconds: number, durationSeconds: number): number {
  const safeTarget = Number.isFinite(targetSeconds) ? targetSeconds : 0
  const safeDuration = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0
  return Math.max(0, Math.min(safeDuration, safeTarget))
}

export function getPlaybackFrame(
  timestampMs: number,
  slideChanges: RecordingSlideChange[],
  pointerEvents: RecordingPointerEvent[],
  transcriptSegments: TranscriptSegment[],
  initialSlideNumber = 1,
): PlaybackFrame {
  const timeMs = Math.max(0, timestampMs)
  const slideIndex = upperBound(slideChanges, timeMs, (event) => event.timestampMs) - 1
  const slideNumber = slideIndex >= 0 ? slideChanges[slideIndex].slideNumber : initialSlideNumber

  const segmentIndex = upperBound(transcriptSegments, timeMs / 1000, (segment) => segment.startTime) - 1
  const candidateSegment = segmentIndex >= 0 ? transcriptSegments[segmentIndex] : null
  const activeTranscriptId = candidateSegment && timeMs / 1000 < candidateSegment.endTime
    ? candidateSegment.id
    : null

  const pointerStart = lowerBound(pointerEvents, timeMs - POINTER_TRAIL_MS, (event) => event.timestampMs)
  const pointerEnd = upperBound(pointerEvents, timeMs, (event) => event.timestampMs)
  const recentEvents = pointerEvents
    .slice(pointerStart, pointerEnd)
    .filter((event) => event.slideNumber === slideNumber)
  const activePointer = recentEvents.at(-1) ?? null
  const activeClick = [...recentEvents].reverse().find(
    (event) => event.eventType === 'click' && timeMs - event.timestampMs <= CLICK_HIGHLIGHT_MS,
  ) ?? null
  const pointerTrail = recentEvents.filter((event) => event.eventType === 'move')

  return { timestampMs: timeMs, slideNumber, activeTranscriptId, activePointer, activeClick, pointerTrail }
}

function lowerBound<T>(values: T[], target: number, getValue: (value: T) => number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (getValue(values[middle]) < target) low = middle + 1
    else high = middle
  }
  return low
}

function upperBound<T>(values: T[], target: number, getValue: (value: T) => number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (getValue(values[middle]) <= target) low = middle + 1
    else high = middle
  }
  return low
}

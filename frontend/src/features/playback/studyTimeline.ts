import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import type { TranscriptSegment } from '../../types/contracts'
import { clampSeekTarget } from './synchronization'

export interface PointerActivityInterval {
  startMs: number
  endMs: number
  slideNumber: number
}

export function getVerifiedTimelineEvents(
  verified: boolean,
  slideChanges: RecordingSlideChange[],
  pointerEvents: RecordingPointerEvent[],
): { slideChanges: RecordingSlideChange[]; pointerEvents: RecordingPointerEvent[] } {
  return verified ? { slideChanges, pointerEvents } : { slideChanges: [], pointerEvents: [] }
}

export function getTimelinePercent(timeSeconds: number, durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0
  const time = Number.isFinite(timeSeconds) ? timeSeconds : 0
  return Math.min(100, Math.max(0, (time / durationSeconds) * 100))
}

/** Joins only adjacent captured samples; it never creates samples inside a run. */
export function getPointerActivityIntervals(
  events: RecordingPointerEvent[],
  durationMs: number,
  maxGapMs = 250,
): PointerActivityInterval[] {
  if (durationMs <= 0 || events.length === 0) return []
  const sorted = [...events]
    .filter((event) => Number.isFinite(event.timestampMs) && event.timestampMs >= 0 && event.timestampMs <= durationMs)
    .sort((a, b) => a.timestampMs - b.timestampMs)
  const intervals: PointerActivityInterval[] = []

  for (const event of sorted) {
    const previous = intervals.at(-1)
    if (previous && previous.slideNumber === event.slideNumber && event.timestampMs - previous.endMs <= maxGapMs) {
      previous.endMs = event.timestampMs
    } else {
      intervals.push({ startMs: event.timestampMs, endMs: event.timestampMs, slideNumber: event.slideNumber })
    }
  }
  return intervals
}

export function getSlideTransitionMarkers(slideChanges: RecordingSlideChange[]): RecordingSlideChange[] {
  return slideChanges.filter((change) => change.previousSlideNumber !== null && change.previousSlideNumber !== change.slideNumber)
}

export function getTranscriptSeekTarget(segment: TranscriptSegment, durationSeconds: number): number {
  return clampSeekTarget(segment.startTime, durationSeconds)
}

export function getSlideSeekTarget(change: RecordingSlideChange, durationSeconds: number): number {
  return clampSeekTarget(change.timestampMs / 1000, durationSeconds)
}

export function getTimelineSeekTarget(positionRatio: number, durationSeconds: number): number {
  const ratio = Number.isFinite(positionRatio) ? Math.min(1, Math.max(0, positionRatio)) : 0
  return clampSeekTarget(ratio * durationSeconds, durationSeconds)
}

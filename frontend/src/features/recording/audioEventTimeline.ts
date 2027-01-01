export interface AudioEventTimelineMapping {
  audioDurationMs: number
  eventDurationMs: number
}

/**
 * MediaRecorder pause/resume omits paused wall time from the encoded stream, like
 * RecordingClock does for events. The endpoint ratio corrects encoder boundary
 * differences without adding pause durations or accumulating segment drift.
 */
export function audioTimeToEventTime(audioTimeMs: number, mapping: AudioEventTimelineMapping): number {
  const { audioDurationMs, eventDurationMs } = mapping
  if (!isUsableDuration(audioDurationMs) || !isUsableDuration(eventDurationMs)) return Math.max(0, audioTimeMs)
  const progress = Math.min(1, Math.max(0, audioTimeMs / audioDurationMs))
  return progress * eventDurationMs
}

export function eventTimeToAudioTime(eventTimeMs: number, mapping: AudioEventTimelineMapping): number {
  const { audioDurationMs, eventDurationMs } = mapping
  if (!isUsableDuration(audioDurationMs) || !isUsableDuration(eventDurationMs)) return Math.max(0, eventTimeMs)
  const progress = Math.min(1, Math.max(0, eventTimeMs / eventDurationMs))
  return progress * audioDurationMs
}

function isUsableDuration(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

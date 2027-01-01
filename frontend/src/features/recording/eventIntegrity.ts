import type {
  RecordingEventBatch,
  RecordingEventIntegrity,
  RecordingPointerEvent,
  RecordingSlideChange,
} from './contracts'

export function inspectRecordingEvents(
  sessionId: string,
  batches: RecordingEventBatch[],
  pointerEvents: RecordingPointerEvent[],
  slideChanges: RecordingSlideChange[],
): RecordingEventIntegrity {
  const versions = [...new Set(batches.map((batch) => batch.schemaVersion ?? 1))]
  const schemaVersion = versions.length === 1 ? versions[0] : null
  const issues: string[] = []
  if (versions.some((version) => !Number.isInteger(version) || version < 1 || version > 2)) {
    issues.push('The event log uses an unsupported schema version.')
  }
  if (versions.length > 1) issues.push('The event log mixes schema versions.')

  for (const batch of batches) {
    if (batch.sessionId !== sessionId || !batch.key.startsWith(`${sessionId}:`)) {
      issues.push('An event batch is associated with a different recording session.')
      break
    }
  }

  const events = [
    ...pointerEvents.map((event) => ({ ...event, eventTimeMs: event.timestampMs })),
    ...slideChanges.map((event) => ({ ...event, eventTimeMs: event.timestampMs })),
  ]
  if (events.some((event) => event.sessionId !== undefined && event.sessionId !== sessionId)) {
    issues.push('An event is associated with a different recording session.')
  }

  if (schemaVersion === 2) {
    if (events.some((event) => event.sessionId !== sessionId)) {
      issues.push('A versioned event is missing its recording session identifier.')
    }
    if (events.some((event) => !Number.isInteger(event.sequence) || event.sequence! < 0)) {
      issues.push('One or more events are missing a valid sequence number.')
    } else {
      const bySequence = [...events].sort((a, b) => a.sequence! - b.sequence!)
      const hasGapOrDuplicate = bySequence.some((event, index) => event.sequence !== index)
      if (hasGapOrDuplicate) issues.push('The event sequence contains a missing or duplicate event.')
      if (bySequence.some((event, index) => index > 0 && event.eventTimeMs < bySequence[index - 1].eventTimeMs)) {
        issues.push('Event sequence order does not match recording timestamps.')
      }
    }
  }

  return {
    status: issues.length ? 'invalid' : schemaVersion === 2 ? 'verified' : 'legacy',
    schemaVersion,
    issues: [...new Set(issues)],
  }
}

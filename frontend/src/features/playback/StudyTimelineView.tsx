import { useMemo } from 'react'
import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import type { TranscriptSegment } from '../../types/contracts'
import { getPointerActivityIntervals, getSlideSeekTarget, getSlideTransitionMarkers, getTimelinePercent, getVerifiedTimelineEvents } from './studyTimeline'

interface StudyTimelineProps {
  currentTime: number
  duration: number
  transcriptSegments: TranscriptSegment[]
  slideChanges: RecordingSlideChange[]
  pointerEvents: RecordingPointerEvent[]
  eventVisualizationVerified: boolean
  unavailableReason?: string
  onSeek: (eventTimeSeconds: number) => void
}

export function StudyTimeline({ currentTime, duration, transcriptSegments, slideChanges, pointerEvents, eventVisualizationVerified, unavailableReason, onSeek }: StudyTimelineProps) {
  const verifiedEvents = useMemo(() => getVerifiedTimelineEvents(eventVisualizationVerified, slideChanges, pointerEvents), [eventVisualizationVerified, pointerEvents, slideChanges])
  const pointerActivity = useMemo(() => getPointerActivityIntervals(verifiedEvents.pointerEvents, duration * 1000), [duration, verifiedEvents.pointerEvents])
  const slideMarkers = useMemo(() => getSlideTransitionMarkers(verifiedEvents.slideChanges), [verifiedEvents.slideChanges])
  const playheadPosition = getTimelinePercent(currentTime, duration)

  return <section className="study-timeline" aria-labelledby="study-timeline-heading">
    <div className="study-timeline-heading">
      <div>
        <p className="eyebrow">LECTURE MAP</p>
        <h2 id="study-timeline-heading">Study timeline</h2>
      </div>
      <p className="study-timeline-readout" aria-live="off"><time>{formatTimelineTime(currentTime)}</time><span> / </span><time>{formatTimelineTime(duration)}</time></p>
    </div>
    <div className="study-timeline-body">
      <div className="study-timeline-labels" aria-hidden="true"><span>Speech</span>{eventVisualizationVerified && <><span>Slides</span><span>Pointer</span></>}</div>
      <div className="study-timeline-plot">
        <div className={`study-timeline-lanes${eventVisualizationVerified ? '' : ' transcript-only'}`} aria-hidden="true">
          <div className="study-timeline-lane study-timeline-speech">
            {transcriptSegments.map((segment) => {
              const left = getTimelinePercent(segment.startTime, duration)
              const width = Math.max(0.35, getTimelinePercent(segment.endTime, duration) - left)
              return <span key={segment.id} className="study-timeline-speech-segment" style={{ left: `${left}%`, width: `${width}%` }} />
            })}
          </div>
          {eventVisualizationVerified && <div className="study-timeline-lane study-timeline-slides">
            {slideMarkers.map((change, index) => <span key={`${change.timestampMs}-${change.slideNumber}-${index}`} className="study-timeline-slide-tick" style={{ left: `${getTimelinePercent(change.timestampMs / 1000, duration)}%` }} />)}
          </div>}
          {eventVisualizationVerified && <div className="study-timeline-lane study-timeline-pointer">
            {pointerActivity.map((interval, index) => {
              const left = getTimelinePercent(interval.startMs / 1000, duration)
              const width = Math.max(0.22, getTimelinePercent(interval.endMs / 1000, duration) - left)
              return <span key={`${interval.startMs}-${interval.slideNumber}-${index}`} className="study-timeline-pointer-run" style={{ left: `${left}%`, width: `${width}%` }} />
            })}
          </div>}
          <span className="study-timeline-playhead" style={{ left: `${playheadPosition}%` }} />
        </div>
        <input
          className="study-timeline-seek"
          type="range"
          min="0"
          max={duration || 0}
          step="0.05"
          value={Math.min(currentTime, duration || currentTime)}
          aria-label="Seek lecture timeline"
          aria-valuetext={`${formatTimelineTime(currentTime)} of ${formatTimelineTime(duration)}`}
          onChange={(event) => onSeek(Number(event.currentTarget.value))}
        />
        {eventVisualizationVerified && slideMarkers.map((change, index) => <button
          key={`marker-${change.timestampMs}-${change.slideNumber}-${index}`}
          type="button"
          className="study-timeline-slide-marker"
          style={{ left: `${getTimelinePercent(change.timestampMs / 1000, duration)}%` }}
          aria-label={`Go to slide ${change.slideNumber} at ${formatTimelineTime(change.timestampMs / 1000)}`}
          title={`Slide ${change.slideNumber} · ${formatTimelineTime(change.timestampMs / 1000)}`}
          onClick={() => onSeek(getSlideSeekTarget(change, duration))}
        />)}
      </div>
    </div>
    <div className="study-timeline-legend" aria-hidden="true"><span><i className="legend-speech" /> Transcript</span>{eventVisualizationVerified && <><span><i className="legend-slide" /> Slide change</span><span><i className="legend-pointer" /> Recorded pointer</span></>}</div>
    {!eventVisualizationVerified ? <p className="study-timeline-empty" role="status">{unavailableReason || 'Slide and pointer timing cannot be verified for this recording.'}</p> : pointerActivity.length === 0 && <p className="study-timeline-empty">No pointer activity is available on this timeline.</p>}
  </section>
}

function formatTimelineTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return `${Math.floor(safe / 60).toString().padStart(2, '0')}:${(safe % 60).toString().padStart(2, '0')}`
}

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { ArrowLeft, BookOpenText, CircleAlert, Pause, Play, RotateCcw, RotateCw, Volume2 } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { getLecture, getLecturePdfRevisionInfo, getRecordingTranscript } from '../../services/api'
import type { Lecture, TranscriptSegment } from '../../types/contracts'
import { PdfViewer } from '../lectures/PdfViewer'
import { LocalRecordingStore } from '../recording/localRecordingStore'
import type { RecordingSession, RecordingSnapshot } from '../recording/contracts'
import { audioTimeToEventTime, eventTimeToAudioTime } from '../recording/audioEventTimeline'
import { clampSeekTarget, getPlaybackFrame } from './synchronization'
import { getVerifiedPdfRevisionUrl } from './pdfRevision'
import { StudyTimeline } from './StudyTimelineView'
import { getTranscriptSeekTarget } from './studyTimeline'
import { StudyArtifactWorkspace } from './StudyArtifactWorkspace'
import { PlayerVisualizationPanel } from './PlayerVisualizationPanel'
import { getPlayerVisualizations } from './playerVisualizations'
import { useStudyArtifacts } from './useStudyArtifacts'

interface PlayerData { lecture: Lecture; session: RecordingSession; snapshot: RecordingSnapshot; audio: Blob; pdfUrl: string | null; pdfIntegrityMessage: string }

export function StudentPlayer() {
  const { lectureId = '', recordingId = '' } = useParams()
  const { artifacts, loading: artifactsLoading, error: artifactsError, refresh: refreshArtifacts } = useStudyArtifacts(lectureId)
  const store = useMemo(() => new LocalRecordingStore(), [])
  const audioRef = useRef<HTMLAudioElement>(null)
  const transcriptRefs = useRef(new Map<string, HTMLLIElement>())
  const [data, setData] = useState<PlayerData | null>(null)
  const [audioUrl, setAudioUrl] = useState('')
  const [segments, setSegments] = useState<TranscriptSegment[]>([])
  const [transcriptError, setTranscriptError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [volume, setVolume] = useState(1)
  const [pdfPageCount, setPdfPageCount] = useState(0)
  const [browsePage, setBrowsePage] = useState<number | null>(null)
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null)
  const [artifactEditorDirty, setArtifactEditorDirty] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [lecture, sessions] = await Promise.all([getLecture(lectureId), store.list(lectureId)])
        const session = sessions.find((item) => item.id === recordingId)
        if (!session) throw new Error('This recording is not available in the current browser profile.')
        if (session.status !== 'complete' && session.status !== 'recovered') throw new Error('This recording is incomplete. Recover it in the lecturer workspace before playback.')
        const [snapshot, audio] = await Promise.all([store.snapshot(session.id), store.getAudio(session.id)])
        if (!snapshot) throw new Error('The saved recording events are unavailable.')
        if (!audio || audio.size === 0) throw new Error('The original audio is unavailable or empty in this browser profile.')
        let pdfUrl: string | null = null
        let pdfIntegrityMessage = ''
        if (!session.pdfRevisionHash) {
          pdfIntegrityMessage = 'This older recording does not identify the PDF revision used at record time. Audio and transcript are available, but slides and pointer replay are hidden because their alignment cannot be verified.'
        } else {
          try {
            const revision = await getLecturePdfRevisionInfo(lectureId, session.pdfRevisionHash)
            pdfUrl = getVerifiedPdfRevisionUrl(lectureId, session.pdfRevisionHash, revision.sha256)
            if (!pdfUrl) throw new Error('The saved PDF revision hash did not match.')
          } catch (cause) {
            pdfIntegrityMessage = cause instanceof Error
              ? `The original PDF revision is unavailable or failed its integrity check. Slides and pointer replay are hidden. ${cause.message}`
              : 'The original PDF revision is unavailable or failed its integrity check. Slides and pointer replay are hidden.'
          }
        }
        if (active) {
          setData({ lecture, session, snapshot, audio, pdfUrl, pdfIntegrityMessage })
          setLoading(false)
        }
        try {
          const savedSegments = await getRecordingTranscript(lectureId, recordingId)
          if (active) setSegments([...savedSegments].sort((a, b) => a.startTime - b.startTime))
        } catch (cause) {
          if (active) setTranscriptError(cause instanceof Error ? cause.message : 'Transcript could not be loaded. Audio playback is still available.')
        }
      } catch (cause) {
        if (active) setLoadError(cause instanceof Error ? cause.message : 'This lecture could not be opened.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false; store.close() }
  }, [lectureId, recordingId, store])

  useEffect(() => {
    if (!data) return
    const url = URL.createObjectURL(data.audio)
    setAudioUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [data])

  const onPageCount = useCallback((count: number) => setPdfPageCount(count), [])
  const mappedSegments = useMemo(() => data ? segments.map((segment) => ({
    ...segment,
    startTime: audioTimeToEventTime(segment.startTime * 1000, {
      audioDurationMs: audioDuration * 1000,
      eventDurationMs: data.session.durationMs,
    }) / 1000,
    endTime: audioTimeToEventTime(segment.endTime * 1000, {
      audioDurationMs: audioDuration * 1000,
      eventDurationMs: data.session.durationMs,
    }) / 1000,
  })) : segments, [audioDuration, data, segments])
  const frame = useMemo(() => data ? getPlaybackFrame(currentTime * 1000, data.snapshot.slideChanges, data.snapshot.pointerEvents, mappedSegments) : null, [currentTime, data, mappedSegments])
  const selectedSegment = segments.find((segment) => segment.id === selectedSegmentId) ?? null
  const studySegment = segments.find((segment) => segment.id === (selectedSegmentId ?? frame?.activeTranscriptId)) ?? null
  const playerVisualizations = useMemo(() => getPlayerVisualizations({
    artifacts, lectureId, recordingId, segment: studySegment, segments,
    pinnedPdfSha256: data?.session.pdfRevisionHash ?? null, pdfAvailable: !!data?.pdfUrl,
  }), [artifacts, lectureId, recordingId, studySegment, segments, data?.session.pdfRevisionHash, data?.pdfUrl])
  const mappedSelectedSegment = selectedSegment ? mappedSegments.find((segment) => segment.id === selectedSegment.id) : null
  const hasRecordedSlideAtSelection = !!data && !!mappedSelectedSegment
    && data.snapshot.slideChanges.some((change) => change.timestampMs <= mappedSelectedSegment.startTime * 1000)
  const selectedSlideNumber = data && mappedSelectedSegment && hasRecordedSlideAtSelection
    ? getPlaybackFrame(mappedSelectedSegment.startTime * 1000, data.snapshot.slideChanges, data.snapshot.pointerEvents, mappedSegments).slideNumber
    : null

  useEffect(() => {
    if (frame?.activeTranscriptId) transcriptRefs.current.get(frame.activeTranscriptId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [frame?.activeTranscriptId])

  async function togglePlayback() {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      setBrowsePage(null)
      try { await audio.play() } catch { setLoadError('The browser could not play this saved audio. Check the recording format or try another browser.') }
    } else audio.pause()
  }

  function seekTo(seconds: number) {
    const audio = audioRef.current
    if (!audio) return
    setBrowsePage(null)
    const eventDurationMs = data?.session.durationMs || audioDuration * 1000
    const max = eventDurationMs / 1000
    const next = clampSeekTarget(seconds, max)
    audio.currentTime = eventTimeToAudioTime(next * 1000, {
      audioDurationMs: Number.isFinite(audio.duration) ? audio.duration * 1000 : 0,
      eventDurationMs,
    }) / 1000
    setSelectedSegmentId(null)
    setCurrentTime(next)
  }

  function selectTranscriptSegment(segment: TranscriptSegment) {
    const mapped = mappedSegments.find((item) => item.id === segment.id)
    if (mapped) seekTo(getTranscriptSeekTarget(mapped, shownDuration))
    setSelectedSegmentId(segment.id)
  }

  function prepareArtifactSegment(segment: TranscriptSegment) {
    audioRef.current?.pause()
    selectTranscriptSegment(segment)
  }

  function guardLibraryNavigation(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (artifactEditorDirty && !window.confirm('Leave without saving this visual explanation?')) event.preventDefault()
  }

  const eventIntegrityUsable = data?.snapshot.eventIntegrity.status !== 'invalid'
  const canShowVerifiedPresentation = !!data?.pdfUrl && eventIntegrityUsable
  const eventVisualizationVerified = canShowVerifiedPresentation
  const visualizationUnavailableReason = !data?.pdfUrl
    ? 'Audio and transcript remain available. The original PDF revision cannot be confirmed, so slide changes and pointer events are not shown.'
    : 'Audio and transcript remain available. Recorded slide and pointer events failed integrity checks and are hidden.'
  const shownDuration = data?.session.durationMs ? data.session.durationMs / 1000 : audioDuration
  if (loading) return <main className="app-shell"><div className="loading-panel" role="status">Loading saved lecture…</div></main>
  if (loadError || !data) return <main className="app-shell"><header className="topbar"><Link className="brand" to="/student">Caption the Pointer</Link></header><section className="student-player-error"><div className="alert alert-error" role="alert"><CircleAlert size={18} />{loadError || 'Recording unavailable.'}</div><p>Audio and recorded events are kept in the browser profile where they were captured.</p><Link className="back-link" to="/student"><ArrowLeft size={16} /> Student library</Link></section></main>

  return <main className="app-shell student-player-shell">
    <header className="topbar student-player-topbar"><Link className="brand" to="/student" onClick={guardLibraryNavigation}><span className="brand-mark"><BookOpenText size={19} /></span><span>Caption the Pointer</span></Link><Link className="back-link" to="/student" onClick={guardLibraryNavigation}><ArrowLeft size={16} /> Lecture library</Link></header>
    <section className="student-player-heading"><div><p className="eyebrow">{data.lecture.subject.toUpperCase()} · STUDENT VIEW</p><h1>{data.lecture.title}</h1><p>{data.lecture.lecturer ? `${data.lecture.lecturer} · ` : ''}{new Date(data.session.createdAt).toLocaleString()} · {data.session.status === 'recovered' ? 'Recovered recording' : 'Saved recording'}</p></div><span className="local-library-note compact">Audio and pointer data are loaded from this browser.</span></section>
    <div className="student-player-layout">
      <section className="student-player-presentation" aria-label="Synchronized presentation">
        {canShowVerifiedPresentation && data.pdfUrl ? <>
          <PdfViewer url={data.pdfUrl} lectureTitle={data.lecture.title} onPageCount={onPageCount}
            controlledPageNumber={browsePage ?? frame?.slideNumber ?? 1}
            onBrowsePage={(page) => { audioRef.current?.pause(); setBrowsePage(page) }}
            pointerReplay={browsePage === null ? { audioRef, pointerEvents: data.snapshot.pointerEvents, slideChanges: data.snapshot.slideChanges, eventDurationMs: data.session.durationMs } : undefined} />
          {browsePage !== null && <p className="player-note" role="status">Browsing slides. Pointer replay is paused. <button type="button" className="button button-secondary" onClick={() => setBrowsePage(null)}>Return to recording</button></p>}
        </> : <div className="player-empty-panel player-presentation-unavailable" role="status"><strong>Presentation unavailable</strong><p>{!data.pdfUrl ? data.pdfIntegrityMessage || 'The original presentation PDF is unavailable.' : `Recorded slide and pointer events could not be verified. ${data.snapshot.eventIntegrity.issues.join(' ')}`}</p><small>Audio and transcript remain available below.</small></div>}
        {data.snapshot.eventIntegrity.status === 'legacy' && data.pdfUrl && <p className="player-note">This older event log has no sequence metadata. Playback uses its saved timestamps, but event completeness cannot be verified.</p>}
        {data.snapshot.pointerEvents.length === 0 && <p className="player-note">No pointer events were captured for this recording.</p>}
        {data.snapshot.slideChanges.length === 0 && <p className="player-note">No slide changes were captured. The player starts on slide 1.</p>}
      </section>
      <aside className="student-transcript-panel" aria-labelledby="student-transcript-heading">
        <div className="student-transcript-heading"><div><p className="eyebrow">TRANSCRIPT</p><h2 id="student-transcript-heading">Recorded speech</h2></div><span>{segments.length ? `${segments.length} segments` : 'No transcript'}</span></div>
        {transcriptError && <p className="transcript-message transcript-error" role="alert">{transcriptError}</p>}
        {segments.length === 0 ? <div className="student-transcript-empty">{transcriptError ? 'Transcript unavailable. You can still play the saved audio.' : 'No transcript is saved for this recording yet.'}</div> : <ol className="student-transcript-segments">{mappedSegments.map((segment) => <li key={segment.id} ref={(node) => { if (node) transcriptRefs.current.set(segment.id, node); else transcriptRefs.current.delete(segment.id) }} className={`${frame?.activeTranscriptId === segment.id ? 'is-current' : ''} ${selectedSegmentId === segment.id ? 'is-selected' : ''}`}><button type="button" className="transcript-segment-button" onClick={() => selectTranscriptSegment(segment)} aria-current={frame?.activeTranscriptId === segment.id ? 'true' : undefined} aria-pressed={selectedSegmentId === segment.id}><time>{formatTranscriptTime(segment.startTime)}</time><span>{segment.text}</span></button></li>)}</ol>}
      </aside>
      <div className="student-player-visualization">
        <PlayerVisualizationPanel segment={studySegment} visuals={playerVisualizations} loading={artifactsLoading} error={artifactsError} onRetry={() => void refreshArtifacts()} onSelectSegment={selectTranscriptSegment} />
      </div>
    </div>
    <StudyTimeline currentTime={currentTime} duration={shownDuration} transcriptSegments={mappedSegments} slideChanges={data.snapshot.slideChanges} pointerEvents={data.snapshot.pointerEvents} eventVisualizationVerified={eventVisualizationVerified} unavailableReason={visualizationUnavailableReason} onSeek={seekTo} />
    <section className="student-player-controls" aria-label="Audio playback controls">
      <audio ref={audioRef} src={audioUrl || undefined} preload="metadata" onLoadedMetadata={(event) => { const audio = event.currentTarget; setAudioDuration(audio.duration || 0); setCurrentTime(audioTimeToEventTime(audio.currentTime * 1000, { audioDurationMs: audio.duration * 1000, eventDurationMs: data.session.durationMs }) / 1000) }} onTimeUpdate={(event) => { const audio = event.currentTarget; if (!audio.paused) setSelectedSegmentId(null); setCurrentTime(audioTimeToEventTime(audio.currentTime * 1000, { audioDurationMs: audio.duration * 1000, eventDurationMs: data.session.durationMs || audio.duration * 1000 }) / 1000) }} onDurationChange={(event) => setAudioDuration(event.currentTarget.duration || 0)} onPlay={() => { setPlaying(true); setSelectedSegmentId(null) }} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <div className="player-main-controls"><button className="icon-button player-skip" type="button" aria-label="Back 10 seconds" onClick={() => seekTo(currentTime - 10)}><RotateCcw size={19} /><span>10</span></button><button className="player-play-button" type="button" onClick={() => void togglePlayback()} aria-label={playing ? 'Pause lecture' : 'Play lecture'}>{playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}</button><button className="icon-button player-skip" type="button" aria-label="Forward 10 seconds" onClick={() => seekTo(currentTime + 10)}><RotateCw size={19} /><span>10</span></button></div>
      <div className="player-timeline"><span className="player-time">{formatTime(currentTime)}</span><label className="visually-hidden" htmlFor="lecture-seek">Seek through lecture</label><input id="lecture-seek" type="range" min="0" max={shownDuration || 0} step="0.05" value={Math.min(currentTime, shownDuration || currentTime)} onChange={(event) => seekTo(Number(event.target.value))} /><span className="player-time">{formatTime(shownDuration)}</span></div>
      <label className="player-rate">Speed<select aria-label="Playback speed" value={playbackRate} onChange={(event) => { const rate = Number(event.target.value); setPlaybackRate(rate); if (audioRef.current) audioRef.current.playbackRate = rate }}><option value="0.75">0.75×</option><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
      <label className="player-volume"><Volume2 size={17} /><span className="visually-hidden">Volume</span><input aria-label="Volume" type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => { const next = Number(event.target.value); setVolume(next); if (audioRef.current) audioRef.current.volume = next }} /></label>
      {pdfPageCount > 0 && frame && <span className="player-slide-status">Slide {browsePage ?? frame.slideNumber} / {pdfPageCount}</span>}
    </section>
    <StudyArtifactWorkspace
      lectureId={lectureId}
      recordingId={recordingId}
      pinnedPdfSha256={data.session.pdfRevisionHash ?? null}
      pdfAvailable={!!data.pdfUrl}
      pdfUrl={data.pdfUrl}
      slideContextAvailable={canShowVerifiedPresentation}
      slideNumber={canShowVerifiedPresentation && pdfPageCount > 0 && selectedSlideNumber && selectedSlideNumber <= pdfPageCount ? selectedSlideNumber : null}
      segments={segments}
      selectedSegment={selectedSegment}
      artifacts={artifacts}
      listLoading={artifactsLoading}
      listError={artifactsError}
      refreshArtifacts={refreshArtifacts}
      onSelectSegment={prepareArtifactSegment}
      onDirtyChange={setArtifactEditorDirty}
    />
  </main>
}

function formatTime(seconds: number) { const total = Math.floor(seconds || 0); return `${Math.floor(total / 60).toString().padStart(2, '0')}:${(total % 60).toString().padStart(2, '0')}` }
function formatTranscriptTime(seconds: number) { return formatTime(seconds) }

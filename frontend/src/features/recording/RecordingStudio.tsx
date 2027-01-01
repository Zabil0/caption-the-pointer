import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, CircleAlert, Download, Mic2, Pause, Play, Square, Trash2 } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { getLecture, getRecordingTranscript, transcribeRecording, updateLecture, updateTranscriptSegmentText } from '../../services/api'
import type { RecordingTranscriptSegment } from '../../services/api'
import type { Lecture } from '../../types/contracts'
import { PdfViewer } from '../lectures/PdfViewer'
import type { RecordingSession } from './contracts'
import { LocalRecordingStore } from './localRecordingStore'
import { getAudioDurationMs } from './audioMetadata'
import { MicrophoneError, listMicrophones, requestMicrophone } from './microphone'
import { RecordingController, supportedAudioMimeType } from './recordingController'
import type { StopResult } from './recordingController'

type StudioState = 'loading' | 'ready' | 'recording' | 'paused' | 'saving'

export function RecordingStudio() {
  const { lectureId = '' } = useParams()
  const inputRef = useRef<HTMLSelectElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const controllerRef = useRef<RecordingController | null>(null)
  const leaveApprovedRef = useRef(false)
  const dialogRef = useRef<HTMLElement | null>(null)
  const store = useMemo(() => new LocalRecordingStore(), [])
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [displayedSlide, setDisplayedSlide] = useState(1)
  const [studioState, setStudioState] = useState<StudioState>('loading')
  const [loadError, setLoadError] = useState('')
  const [devices, setDevices] = useState<{ deviceId: string; label: string }[]>([])
  const [selectedDevice, setSelectedDevice] = useState('')
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false)
  const [recordingConsent, setRecordingConsent] = useState(false)
  const [microphoneMessage, setMicrophoneMessage] = useState('Select a microphone and enable it before recording.')
  const [microphoneError, setMicrophoneError] = useState('')
  const [recordingError, setRecordingError] = useState('')
  const [elapsedMs, setElapsedMs] = useState(0)
  const [recordings, setRecordings] = useState<RecordingSession[]>([])
  const [interrupted, setInterrupted] = useState<RecordingSession[]>([])
  const [stopResult, setStopResult] = useState<StopResult | null>(null)
  const [confirmStop, setConfirmStop] = useState(false)
  const [resumeAfterStopConfirm, setResumeAfterStopConfirm] = useState(false)
  const [pendingNavigationUrl, setPendingNavigationUrl] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState<string | null>(null)

  useEffect(() => {
    if (!confirmStop && !confirmDiscard) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = dialogRef.current
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? [])
    focusable()[0]?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (confirmStop) cancelStopConfirmation()
        else setConfirmDiscard(null)
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (items.length === 0) { event.preventDefault(); return }
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [confirmStop, confirmDiscard])

  useEffect(() => {
    let active = true
    getLecture(lectureId)
      .then((item) => {
        if (!active) return
        setLecture(item)
        if (!item.pdfUrl) setLoadError('Upload a presentation PDF before entering the recording studio.')
      })
      .catch((cause: unknown) => { if (active) setLoadError(cause instanceof Error ? cause.message : 'The lecture studio could not be opened.') })
      .finally(() => { if (active) setStudioState('ready') })
    const availableMediaDevices = navigator.mediaDevices as MediaDevices | undefined
    if (availableMediaDevices && typeof availableMediaDevices.enumerateDevices === 'function') {
      listMicrophones(navigator.mediaDevices)
        .then((microphones) => {
          if (!active) return
          setDevices(microphones)
          setSelectedDevice(microphones[0]?.deviceId ?? '')
          if (microphones.length === 0) setMicrophoneError('No microphone was found. Connect a microphone and reload this page.')
        })
        .catch((cause: unknown) => {
          if (active) setMicrophoneError(cause instanceof Error ? cause.message : 'Could not list microphone devices.')
        })
    } else {
      setMicrophoneError('This browser does not support microphone access.')
    }
    return () => { active = false }
  }, [lectureId])

  const refreshLocalSessions = useCallback(async () => {
    const pending = await store.interruptOpenSessions(lectureId)
    setInterrupted(pending)
    setRecordings(await store.list(lectureId))
  }, [lectureId, store])

  useEffect(() => {
    refreshLocalSessions().catch((cause: unknown) => {
      setRecordingError(cause instanceof Error ? cause.message : 'Local recording storage is unavailable.')
    })
  }, [refreshLocalSessions])

  useEffect(() => {
    if (studioState !== 'recording' && studioState !== 'paused') return
    const controller = controllerRef.current
    if (!controller) return
    const timer = window.setInterval(() => {
      setElapsedMs(controller.clock.elapsedMs())
      void controller.tick().catch((cause: unknown) => setRecordingError(cause instanceof Error ? cause.message : 'Local save failed.'))
      if (controller.error) setRecordingError(controller.error)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [studioState])

  useEffect(() => () => {
    const controller = controllerRef.current
    if (controller && (controller.clock.isRunning || controller.clock.state === 'paused')) void controller.stop()
    streamRef.current?.getTracks().forEach((track) => track.stop())
  }, [store])

  useEffect(() => {
    if (studioState !== 'recording' && studioState !== 'paused') return
    const guardLinkNavigation = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target
      if (!(target instanceof Element)) return
      const link = target.closest<HTMLAnchorElement>('a[href]')
      if (!link || link.target || link.hasAttribute('download')) return
      const destination = new URL(link.href, window.location.href)
      if (destination.origin !== window.location.origin || destination.href === window.location.href) return
      event.preventDefault()
      setPendingNavigationUrl(destination.href)
      requestStopConfirmation()
    }
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (leaveApprovedRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    document.addEventListener('click', guardLinkNavigation, true)
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => {
      document.removeEventListener('click', guardLinkNavigation, true)
      window.removeEventListener('beforeunload', warnBeforeUnload)
    }
  }, [studioState])

  const onSlideCount = useCallback((count: number) => {
    setLecture((current) => current && current.slideCount !== count ? { ...current, slideCount: count } : current)
    updateLecture(lectureId, { slideCount: count }).catch(() => setRecordingError('The slide count could not be saved to the lecture.'))
  }, [lectureId])

  const onSlideChange = useCallback((slideNumber: number) => {
    setDisplayedSlide(slideNumber)
    controllerRef.current?.setDisplayedSlide(slideNumber)
  }, [])

  const onPointerEvent = useCallback((x: number, y: number, eventType: 'move' | 'click') => {
    controllerRef.current?.recordPointer(x, y, eventType)
  }, [])

  async function enableMicrophone() {
    setMicrophoneError('')
    try {
      const stream = await requestMicrophone(navigator.mediaDevices, selectedDevice || undefined)
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = stream
      for (const track of stream.getAudioTracks()) {
        track.addEventListener('ended', () => {
          setMicrophoneEnabled(false)
          setMicrophoneError('The microphone disconnected. Recording was stopped so the saved audio does not silently continue without microphone input.')
          if (controllerRef.current?.clock.isRunning || controllerRef.current?.clock.state === 'paused') void stopRecording()
        }, { once: true })
      }
      setMicrophoneEnabled(true)
      setMicrophoneMessage('Microphone ready. Audio stays in this browser on this device.')
      try {
        const nextDevices = await listMicrophones(navigator.mediaDevices)
        setDevices(nextDevices)
        if (selectedDevice) setSelectedDevice(selectedDevice)
      } catch {
        setMicrophoneMessage('Microphone ready. Device names could not be refreshed.')
      }
    } catch (cause) {
      if (cause instanceof MicrophoneError) setMicrophoneError(cause.message)
      else setMicrophoneError(cause instanceof Error ? cause.message : 'The microphone could not be opened.')
      setMicrophoneEnabled(false)
    }
  }

  async function startRecording() {
    if (!lecture || !streamRef.current || !microphoneEnabled) return
    if (!lecture.pdfSha256) {
      setRecordingError('The presentation revision could not be verified. Reload the lecture or upload the PDF again before recording.')
      return
    }
    setRecordingError('')
    setStopResult(null)
    try {
      const controller = new RecordingController(store, undefined, undefined, (message) => {
        setRecordingError(message)
        void stopRecording()
      })
      controllerRef.current = controller
      const mimeType = supportedAudioMimeType()
      await controller.start(lecture.id, streamRef.current, displayedSlide, mimeType, lecture.pdfSha256)
      setElapsedMs(0)
      setStudioState('recording')
    } catch (cause) {
      setRecordingError(cause instanceof Error ? cause.message : 'Recording could not start. Check microphone access and local storage.')
      setStudioState('ready')
    }
  }

  function pauseRecording() {
    try {
      const controller = controllerRef.current
      controller?.pause()
      if (controller?.clock.state === 'paused') {
        setStudioState('paused')
        setElapsedMs(controller.clock.elapsedMs())
      }
    } catch (cause) {
      setRecordingError(cause instanceof Error ? cause.message : 'The recording could not be paused.')
    }
  }

  function resumeRecording() {
    const controller = controllerRef.current
    if (!controller) return
    try {
      controller.resume()
      setStudioState('recording')
    } catch (cause) {
      setRecordingError(cause instanceof Error ? cause.message : 'The recording could not be resumed.')
    }
  }

  function requestStopConfirmation() {
    const shouldResume = controllerRef.current?.clock.state === 'recording'
    if (shouldResume) {
      pauseRecording()
      if (controllerRef.current?.clock.state !== 'paused') return
    }
    setResumeAfterStopConfirm(shouldResume)
    setConfirmStop(true)
  }

  function cancelStopConfirmation() {
    setConfirmStop(false)
    setPendingNavigationUrl(null)
    if (resumeAfterStopConfirm) resumeRecording()
    setResumeAfterStopConfirm(false)
  }

  function disableMicrophone() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setMicrophoneEnabled(false)
    setMicrophoneMessage('Microphone is off. Audio is not being captured.')
  }

  async function stopRecording(): Promise<boolean> {
    setConfirmStop(false)
    setResumeAfterStopConfirm(false)
    const destination = pendingNavigationUrl
    setPendingNavigationUrl(null)
    const controller = controllerRef.current
    if (!controller) return false
    setStudioState('saving')
    let saved = false
    try {
      const result = await controller.stop()
      if (result) setStopResult(result)
      saved = result?.saved === true
      if (controller.error) setRecordingError(controller.error)
      if (!saved && destination) setRecordingError('The recording could not be confirmed as saved. Stay in the studio, download the available audio, and check its event log before leaving.')
      setElapsedMs(result?.durationMs ?? controller.clock.elapsedMs())
      await refreshLocalSessions()
    } catch (cause) {
      setRecordingError(cause instanceof Error ? cause.message : 'The recording could not be finalized.')
    } finally {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      setMicrophoneEnabled(false)
      setRecordingConsent(false)
      setStudioState('ready')
    }
    if (saved && destination) {
      leaveApprovedRef.current = true
      window.location.assign(destination)
    }
    return saved
  }

  async function recover(sessionId: string) {
    try {
      await store.recover(sessionId)
      setInterrupted((items) => items.filter((item) => item.id !== sessionId))
      await refreshLocalSessions()
    } catch (cause) {
      setRecordingError(cause instanceof Error ? cause.message : 'The interrupted recording could not be recovered.')
    }
  }

  async function discard(sessionId: string) {
    try {
      await store.remove(sessionId)
      setInterrupted((items) => items.filter((item) => item.id !== sessionId))
      setRecordings((items) => items.filter((item) => item.id !== sessionId))
    } catch (cause) {
      setRecordingError(cause instanceof Error ? cause.message : 'The local recording could not be removed.')
    }
  }

  if (studioState === 'loading') return <main className="app-shell"><div className="loading-panel" role="status">Opening recording studio…</div></main>
  if (loadError || !lecture) return <main className="app-shell"><div className="topbar"><Link className="brand" to="/"><span className="brand-mark"><Mic2 size={19} /></span><span>Caption the Pointer</span></Link></div><div className="form-page"><div className="alert alert-error" role="alert"><CircleAlert size={18} />{loadError || 'Lecture not found.'}</div><Link className="back-link" to="/"><ArrowLeft size={16} /> All lectures</Link></div></main>

  const isRecording = studioState === 'recording'
  const isPaused = studioState === 'paused'
  const trackingEnabled = isRecording && !!controllerRef.current

  return (
    <main className="app-shell studio-shell">
      <header className="topbar studio-topbar">
        <Link className="brand" to={`/lectures/${lecture.id}`}><span className="brand-mark"><Mic2 size={19} /></span><span>Lecturer Studio</span></Link>
        <div className="studio-top-title">{lecture.title}</div>
        <div className={`record-status ${isRecording ? 'is-recording' : isPaused ? 'is-paused' : ''}`} role="status"><span />{isRecording ? 'Recording' : isPaused ? 'Paused' : studioState === 'saving' ? 'Saving' : 'Ready'}</div>
        <div className="studio-timer" aria-label={`Recording time ${formatTime(elapsedMs)}`}>{formatTime(elapsedMs)}</div>
        {(isRecording || isPaused) && <button className="button button-stop" type="button" onClick={requestStopConfirmation}><Square size={13} fill="currentColor" /> Stop</button>}
      </header>

      <section className="studio-body">
        <div className="studio-config">
          <div className="studio-heading"><div><p className="eyebrow">PRESENTATION STUDIO</p><h1>{lecture.title}</h1><p>{lecture.subject}{lecture.lecturer ? ` · ${lecture.lecturer}` : ''}</p></div><Link className="back-link" to={`/lectures/${lecture.id}`}><ArrowLeft size={15} /> Lecture details</Link></div>

          <section className="microphone-card" aria-labelledby="mic-heading">
            <div className="microphone-title"><span className="mic-icon"><Mic2 size={17} /></span><div><h2 id="mic-heading">Microphone</h2><p>{microphoneMessage}</p></div></div>
            <div className="microphone-controls">
              <label className="visually-hidden" htmlFor="microphone-device">Select microphone</label>
              <select id="microphone-device" ref={inputRef} value={selectedDevice} onChange={(event) => { setSelectedDevice(event.target.value); if (microphoneEnabled) { streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; setMicrophoneEnabled(false); setMicrophoneMessage('Enable the newly selected microphone before recording.') } }} disabled={isRecording || isPaused || studioState === 'saving'}>
                {devices.length === 0 && <option value="">Default microphone</option>}
                {devices.map((device, index) => <option key={device.deviceId || `device-${index}`} value={device.deviceId}>{device.label}</option>)}
              </select>
              {!microphoneEnabled ? <button className="button button-secondary" type="button" onClick={enableMicrophone} disabled={isRecording || isPaused || studioState === 'saving'}>Enable microphone</button> : <><span className="mic-ready"><Check size={14} /> Microphone enabled</span><button className="button button-quiet mic-disable" type="button" onClick={disableMicrophone} disabled={isRecording || isPaused || studioState === 'saving'}>Turn off</button></>}
            </div>
            {microphoneError && <p className="inline-error" role="alert"><CircleAlert size={15} />{microphoneError}</p>}
          </section>

          <section className="record-controls" aria-label="Recording controls">
            <div><p className="eyebrow">RECORDING</p><strong>{isRecording ? 'Capture is active' : isPaused ? 'Capture is paused' : studioState === 'saving' ? 'Saving audio and events' : 'Ready when you are'}</strong><small>Audio and events use the same active recording clock.</small></div>
            {studioState === 'ready' ? <button className="button button-record" type="button" onClick={startRecording} disabled={!microphoneEnabled || !recordingConsent}><span /> Start recording</button> : isRecording ? <button className="button button-secondary" type="button" onClick={pauseRecording}><Pause size={15} fill="currentColor" /> Pause</button> : isPaused ? <button className="button button-primary" type="button" onClick={resumeRecording}><Play size={15} fill="currentColor" /> Resume</button> : <span className="saving-label">Please keep this tab open…</span>}
          </section>
          {studioState === 'ready' && <label className="record-consent"><input type="checkbox" checked={recordingConsent} onChange={(event) => setRecordingConsent(event.target.checked)} /><span>I have permission to record this lecture.</span></label>}
          <p className="local-only-note">Recordings stay in this browser unless you choose Transcribe. Transcription sends audio to the local API on this computer; it is not sent to an external speech service.</p>
        </div>

        {recordingError && <div className="alert alert-error studio-alert" role="alert"><CircleAlert size={18} />{recordingError}</div>}
        {stopResult && <div className={`alert ${stopResult.saved ? 'alert-success' : 'alert-error'} studio-alert`} role="status">{stopResult.saved ? <Check size={18} /> : <AlertTriangle size={18} />}{stopResult.saved ? 'Recording and event data saved in this browser.' : stopResult.audio.size > 0 ? 'The recording ended with a capture or local-save problem. Download the audio now and review the saved event log.' : 'The browser did not produce audio data. Check microphone access and try again.'}{stopResult.audio.size > 0 && !stopResult.saved && <button className="retry-button" type="button" onClick={() => downloadAudio(stopResult.audio, `${safeName(lecture.title)}.${audioExtension(stopResult.audio.type)}`)}><Download size={14} /> Download audio</button>}</div>}

        {lecture.pdfUrl && <PdfViewer url={lecture.pdfUrl} lectureTitle={lecture.title} onPageCount={onSlideCount} onSlideChange={onSlideChange} trackingEnabled={trackingEnabled} onPointerEvent={onPointerEvent} />}

        {interrupted.length > 0 && <section className="recovery-panel" aria-labelledby="recovery-heading"><p className="eyebrow">LOCAL RECOVERY</p><h2 id="recovery-heading">An unfinished recording was found</h2><p>Audio chunks and saved events remain on this device. Recover the recording or remove the local copy.</p>{interrupted.map((session) => <div className="recovery-row" key={session.id}><span>{new Date(session.createdAt).toLocaleString()} · {formatTime(session.durationMs)}</span><button className="button button-secondary" type="button" onClick={() => void recover(session.id)}>Recover</button><button className="icon-button" type="button" aria-label="Remove interrupted recording" onClick={() => setConfirmDiscard(session.id)}><Trash2 size={16} /></button></div>)}</section>}

        {recordings.filter((session) => session.status === 'complete' || session.status === 'recovered').length > 0 && <section className="saved-recordings" aria-labelledby="saved-heading"><div><p className="eyebrow">THIS DEVICE</p><h2 id="saved-heading">Saved recordings</h2></div>{recordings.filter((session) => session.status === 'complete' || session.status === 'recovered').map((session) => <SavedRecording key={session.id} session={session} store={store} />)}</section>}
      </section>

      {confirmStop && <div className="dialog-backdrop"><section ref={dialogRef} className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="stop-title" aria-describedby="stop-description"><span className="dialog-icon"><AlertTriangle size={20} /></span><h2 id="stop-title">{pendingNavigationUrl ? 'Stop before leaving?' : 'Stop this recording?'}</h2><p id="stop-description">Recording is paused while you decide. The audio and events captured so far will be saved on this device. Leaving is blocked if the save cannot be confirmed.</p><div><button className="button button-secondary" type="button" onClick={cancelStopConfirmation}>Keep recording</button><button className="button button-stop" type="button" onClick={() => void stopRecording()}><Square size={13} fill="currentColor" /> {pendingNavigationUrl ? 'Stop, save, and leave' : 'Stop and save'}</button></div></section></div>}
      {confirmDiscard && <div className="dialog-backdrop"><section ref={dialogRef} className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-description"><span className="dialog-icon"><Trash2 size={18} /></span><h2 id="discard-title">Remove this local recording?</h2><p id="discard-description">Its saved audio chunks and event data will be deleted from this browser. Any transcript remains in the local API database.</p><div><button className="button button-secondary" type="button" onClick={() => setConfirmDiscard(null)}>Keep local data</button><button className="button button-stop" type="button" onClick={() => { const sessionId = confirmDiscard; setConfirmDiscard(null); void discard(sessionId) }}>Remove local data</button></div></section></div>}
    </main>
  )
}

function SavedRecording({ session, store }: { session: RecordingSession; store: LocalRecordingStore }) {
  const [error, setError] = useState('')
  const [segments, setSegments] = useState<RecordingTranscriptSegment[]>([])
  const [transcriptState, setTranscriptState] = useState<'loading' | 'empty' | 'complete' | 'processing' | 'error'>('loading')

  useEffect(() => {
    let active = true
    getRecordingTranscript(session.lectureId, session.id)
      .then((saved) => {
        if (!active) return
        setSegments(saved)
        setTranscriptState(saved.length ? 'complete' : 'empty')
      })
      .catch(() => { if (active) setTranscriptState('error') })
    return () => { active = false }
  }, [session.lectureId, session.id])

  async function createTranscript() {
    setTranscriptState('processing')
    setError('')
    try {
      const audio = await store.getAudio(session.id)
      if (!audio || audio.size === 0) throw new Error('The saved audio is empty or unavailable on this device.')
      const audioDurationMs = await getAudioDurationMs(audio)
      const saved = await transcribeRecording(session.lectureId, session.id, session.durationMs, audio, audioDurationMs)
      setSegments(saved)
      setTranscriptState(saved.length ? 'complete' : 'empty')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Local transcription could not complete.')
      setTranscriptState('error')
    }
  }

  async function saveCorrection(segmentId: string, text: string) {
    setError('')
    try {
      const saved = await updateTranscriptSegmentText(session.lectureId, session.id, segmentId, text)
      setSegments((items) => items.map((item) => item.id === segmentId ? saved : item))
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The correction could not be saved. Your text remains in the editor.')
      return false
    }
  }

  async function downloadAudioFile() {
    try {
      const audio = await store.getAudio(session.id)
      if (!audio) throw new Error('Audio is unavailable in local storage.')
      downloadAudio(audio, `${safeName(session.lectureId)}-${session.id.slice(0, 8)}.${audioExtension(audio.type)}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the saved audio.')
    }
  }

  async function downloadEventsFile() {
    try {
      const snapshot = await store.snapshot(session.id)
      if (!snapshot) throw new Error('Recording event data is unavailable.')
      const data = new Blob([JSON.stringify({ session: { ...snapshot.session, audio: undefined }, eventIntegrity: snapshot.eventIntegrity, pointerEvents: snapshot.pointerEvents, slideChanges: snapshot.slideChanges }, null, 2)], { type: 'application/json' })
      downloadAudio(data, `${session.id}-events.json`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the saved events.')
    }
  }

  return <article className="saved-recording-card">
    <div className="saved-recording-row"><span><strong>{new Date(session.createdAt).toLocaleString()}</strong><small>{formatTime(session.durationMs)} · {session.status === 'recovered' ? 'Recovered' : 'Saved locally'}</small></span><button className="button button-secondary" type="button" onClick={() => void downloadAudioFile()}><Download size={14} /> Audio</button><button className="button button-quiet" type="button" onClick={() => void downloadEventsFile()}>Event log</button></div>
    <section className="transcript-panel" aria-label={`Transcript for recording from ${new Date(session.createdAt).toLocaleString()}`}>
      <div className="transcript-panel-heading"><div><p className="eyebrow">TRANSCRIPT</p><h3>Recorded speech</h3></div>
        <button className="button button-secondary" type="button" onClick={() => void createTranscript()} disabled={transcriptState === 'processing' || transcriptState === 'loading'}>
          {transcriptState === 'processing' ? 'Transcribing locally…' : segments.length ? 'Transcribe again' : 'Transcribe'}
        </button>
      </div>
      <p className="transcript-privacy">Audio is processed by the local API on this computer. The first run downloads model weights; no audio is sent to the model host.</p>
      {transcriptState === 'loading' && <p className="transcript-message" role="status">Checking for a saved transcript…</p>}
      {transcriptState === 'processing' && <p className="transcript-message" role="status">Transcribing on this computer. Longer recordings can take several minutes.</p>}
      {transcriptState === 'error' && <p className="transcript-message transcript-error" role="alert">{error || 'The transcript could not be loaded. Check that the local API is running, then retry.'}</p>}
      {transcriptState === 'empty' && <p className="transcript-message">{error || 'No transcript segments are saved yet. Transcribe this recording to review the recognized speech.'}</p>}
      {(transcriptState === 'complete' || (transcriptState === 'error' && segments.length > 0)) && <ol className="transcript-segments">{segments.map((segment) => <TranscriptCorrectionRow key={segment.id} segment={segment} onSave={saveCorrection} />)}</ol>}
    </section>
  </article>
}

function TranscriptCorrectionRow({ segment, onSave }: {
  segment: RecordingTranscriptSegment
  onSave: (segmentId: string, text: string) => Promise<boolean>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(segment.text)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!editing) setDraft(segment.text)
  }, [editing, segment.text])

  useEffect(() => {
    if (!editing || draft === segment.text) return
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [draft, editing, segment.text])

  async function save() {
    setSaving(true)
    setMessage('')
    const saved = await onSave(segment.id, draft)
    setSaving(false)
    if (saved) {
      setEditing(false)
      setMessage('Correction saved.')
    }
  }

  function cancel() {
    if (draft !== segment.text && !window.confirm('Discard this unsaved transcript correction?')) return
    setDraft(segment.text)
    setEditing(false)
    setMessage('')
  }

  return <li className="transcript-correction-row">
    <time>{formatTranscriptTime(segment.startTime)}–{formatTranscriptTime(segment.endTime)}</time>
    {editing ? <div className="transcript-correction-editor">
      <label className="visually-hidden" htmlFor={`transcript-edit-${segment.id}`}>Correct transcript segment at {formatTranscriptTime(segment.startTime)}</label>
      <textarea id={`transcript-edit-${segment.id}`} value={draft} maxLength={4000} rows={Math.min(5, Math.max(2, Math.ceil(draft.length / 72)))} onChange={(event) => setDraft(event.currentTarget.value)} />
      <div className="transcript-correction-actions"><button className="button button-primary" type="button" onClick={() => void save()} disabled={saving || !draft.trim()}>{saving ? 'Saving…' : 'Save correction'}</button><button className="button button-secondary" type="button" onClick={cancel} disabled={saving}>Cancel</button>{segment.originalText && segment.originalText !== segment.text && <button className="button button-quiet" type="button" onClick={() => setDraft(segment.originalText || '')} disabled={saving}>Restore recognized text</button>}</div>
      <p className="transcript-edit-note">Only text changes. Timing and the original recognized text are retained.</p>
    </div> : <div className="transcript-correction-content"><p>{segment.text}</p><button className="button button-quiet transcript-edit-button" type="button" onClick={() => { setDraft(segment.text); setEditing(true); setMessage('') }}>Edit text</button>{message && <span className="transcript-save-success" role="status">{message}</span>}</div>}
  </li>
}

function downloadAudio(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function safeName(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lecture-recording'
}

function audioExtension(mimeType: string) {
  return mimeType.includes('mp4') ? 'mp4' : 'webm'
}

function formatTime(milliseconds: number) {
  const totalSeconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0')
  const seconds = (totalSeconds % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

function formatTranscriptTime(seconds: number) {
  const tenths = Math.round(seconds * 10)
  const minutes = Math.floor(tenths / 600).toString().padStart(2, '0')
  const wholeSeconds = Math.floor((tenths % 600) / 10).toString().padStart(2, '0')
  const fractional = tenths % 10
  return `${minutes}:${wholeSeconds}.${fractional}`
}

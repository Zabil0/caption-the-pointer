import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, BookOpenText, CircleAlert, FileText, Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import { listLectures } from '../../services/api'
import type { Lecture } from '../../types/contracts'
import type { RecordingSession } from '../recording/contracts'
import { LocalRecordingStore } from '../recording/localRecordingStore'

interface PlayableLecture {
  lecture: Lecture
  recordings: RecordingSession[]
}

export function StudentLibrary() {
  const store = useMemo(() => new LocalRecordingStore(), [])
  const [items, setItems] = useState<PlayableLecture[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const lectures = await listLectures()
        const available = await Promise.all(lectures.map(async (lecture) => {
          const sessions = (await store.list(lecture.id)).filter((session) => session.status === 'complete' || session.status === 'recovered')
          const withAudio = await Promise.all(sessions.map(async (session) => (await store.getAudio(session.id))?.size ? session : null))
          return { lecture, recordings: withAudio.filter((session): session is RecordingSession => session !== null) }
        }))
        if (active) setItems(available.filter((item) => item.recordings.length > 0))
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'The student library could not be loaded.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false; store.close() }
  }, [store])

  return <main className="app-shell student-library-shell">
    <header className="topbar">
      <Link className="brand" to="/"><span className="brand-mark"><BookOpenText size={19} /></span><span>Caption the Pointer</span></Link>
      <Link className="back-link topbar-back" to="/"><ArrowLeft size={16} /> Lecturer workspace</Link>
    </header>
    <section className="dashboard-content" aria-labelledby="student-library-title">
      <div className="page-heading"><div><p className="eyebrow">STUDENT WORKSPACE</p><h1 id="student-library-title">Lecture library</h1><p className="page-intro">Review saved lectures with their original audio, slides, transcript, and recorded pointer activity.</p></div></div>
      <div className="local-library-note">Recordings are stored in the browser profile where they were made. Open this library in that same browser and device to play them.</div>
      {error && <div className="alert alert-error" role="alert"><CircleAlert size={18} />{error}</div>}
      {loading ? <div className="loading-panel" role="status">Finding recordings saved on this device…</div> : !error && items.length === 0 ? <div className="empty-state"><span className="empty-mark"><FileText size={24} /></span><h2>No playable lectures on this device</h2><p>Complete or recover a recording in the lecturer workspace. Its saved audio must be available in this browser profile.</p><Link className="button button-secondary" to="/">Open lecturer workspace</Link></div> : <div className="student-lecture-list" aria-label="Playable lectures">
        {items.map(({ lecture, recordings }) => <section className="student-lecture-card" key={lecture.id}>
          <div className="student-lecture-heading"><span className="lecture-icon"><BookOpenText size={19} /></span><div><h2>{lecture.title}</h2><p>{lecture.subject}{lecture.lecturer ? ` · ${lecture.lecturer}` : ''}</p></div><span className="lecture-meta">{lecture.slideCount} slides</span></div>
          <ol className="student-recording-list">{recordings.map((session) => <li key={session.id}><span className="recording-play-icon"><Play size={15} fill="currentColor" /></span><span className="student-recording-info"><strong>{new Date(session.createdAt).toLocaleString()}</strong><small>{formatDuration(session.durationMs)} · {session.status === 'recovered' ? 'Recovered recording' : 'Saved recording'}</small></span><Link className="button button-primary" to={`/student/lectures/${lecture.id}/recordings/${session.id}`}>Open lecture</Link></li>)}</ol>
        </section>)}
      </div>}
    </section>
    <footer className="page-footer">Caption the Pointer <span>Student workspace · recordings on this device</span></footer>
  </main>
}

function formatDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000)
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
}

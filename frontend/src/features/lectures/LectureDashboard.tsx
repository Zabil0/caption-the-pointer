import { useEffect, useState } from 'react'
import { BookOpenText, CircleAlert, FilePlus2, FileText } from 'lucide-react'
import { Link } from 'react-router-dom'
import { listLectures } from '../../services/api'
import type { Lecture } from '../../types/contracts'

export function LectureDashboard() {
  const [lectures, setLectures] = useState<Lecture[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    let active = true
    listLectures()
      .then((items) => { if (active) setLectures(items) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load lectures.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [reloadCount])

  return (
    <main className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/">
          <span className="brand-mark" aria-hidden="true"><BookOpenText size={19} strokeWidth={1.8} /></span>
          <span>Caption the Pointer</span>
        </Link>
        <Link className="workspace-label student-workspace-link" to="/student">Student workspace</Link>
      </header>

      <section className="dashboard-content" aria-labelledby="page-title">
        <div className="page-heading">
          <div>
            <p className="eyebrow">YOUR LIBRARY</p>
            <h1 id="page-title">Lectures</h1>
            <p className="page-intro">Create a lecture and add its presentation to get started.</p>
          </div>
          <Link className="button button-primary" to="/lectures/new"><FilePlus2 size={17} /> New lecture</Link>
        </div>

        {error && <div className="alert alert-error" role="alert"><CircleAlert size={18} /><span>{error}</span><button className="retry-button" type="button" onClick={() => { setError(''); setLoading(true); setReloadCount((count) => count + 1) }}>Try again</button></div>}
        {loading ? (
          <div className="loading-panel" role="status">Loading your lectures…</div>
        ) : lectures.length === 0 && !error ? (
          <div className="empty-state">
            <span className="empty-mark" aria-hidden="true"><FileText size={24} /></span>
            <h2>Your lecture library is empty</h2>
            <p>Create a lecture, then upload a PDF to preview and navigate its slides.</p>
            <Link className="button button-secondary" to="/lectures/new"><FilePlus2 size={16} /> Create your first lecture</Link>
          </div>
        ) : lectures.length > 0 ? (
          <div className="lecture-list" aria-label="Your lectures">
            {lectures.map((lecture) => (
              <Link className="lecture-row" key={lecture.id} to={`/lectures/${lecture.id}`}>
                <span className="lecture-icon" aria-hidden="true"><FileText size={19} /></span>
                <span className="lecture-main"><strong>{lecture.title}</strong><small>{lecture.subject}{lecture.lecturer ? ` · ${lecture.lecturer}` : ''}</small></span>
                <span className="lecture-meta">{lecture.pdfUrl ? `${lecture.slideCount} slides` : 'PDF not added'}</span>
                <span className={`lecture-status ${lecture.pdfUrl ? 'has-pdf' : ''}`}>{lecture.pdfUrl ? 'Presentation ready' : 'Setup needed'}</span>
              </Link>
            ))}
          </div>
        ) : null}
      </section>
      <footer className="page-footer">Caption the Pointer <span>Lecturer workspace</span></footer>
    </main>
  )
}

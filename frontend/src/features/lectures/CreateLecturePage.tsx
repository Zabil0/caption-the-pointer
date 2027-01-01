import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, BookOpenText, CircleAlert } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { createLecture } from '../../services/api'

export function CreateLecturePage() {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('')
  const [lecturer, setLecturer] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      const lecture = await createLecture({
        title: title.trim(),
        subject: subject.trim(),
        ...(lecturer.trim() ? { lecturer: lecturer.trim() } : {}),
      })
      navigate(`/lectures/${lecture.id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create lecture. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/"><span className="brand-mark"><BookOpenText size={19} /></span><span>Caption the Pointer</span></Link>
        <span className="workspace-label">LECTURER WORKSPACE</span>
      </header>
      <section className="form-page">
        <Link className="back-link" to="/"><ArrowLeft size={16} /> All lectures</Link>
        <p className="eyebrow form-eyebrow">LECTURE SETUP · 1 OF 2</p>
        <h1>Create a lecture</h1>
        <p className="page-intro">Add the details students will use to find this presentation.</p>

        <form className="lecture-form" onSubmit={handleSubmit}>
          <label className="field-label" htmlFor="lecture-title">Lecture title <span>Required</span></label>
          <input id="lecture-title" autoFocus required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="For example, Introduction to limits" />

          <label className="field-label" htmlFor="lecture-subject">Subject <span>Required</span></label>
          <input id="lecture-subject" required maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="For example, Calculus" />

          <label className="field-label" htmlFor="lecture-lecturer">Lecturer name <span>Optional</span></label>
          <input id="lecture-lecturer" maxLength={120} value={lecturer} onChange={(event) => setLecturer(event.target.value)} placeholder="Name shown in your lecture library" />

          {error && <div className="alert alert-error" role="alert"><CircleAlert size={18} />{error}</div>}
          <div className="form-actions">
            <Link className="button button-quiet" to="/">Cancel</Link>
            <button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Creating…' : 'Continue to presentation'}</button>
          </div>
        </form>
      </section>
    </main>
  )
}

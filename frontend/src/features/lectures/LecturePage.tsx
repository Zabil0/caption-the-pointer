import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpenText, Check, CircleAlert, FileUp, LoaderCircle, Mic2, RotateCcw } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { getLecture, updateLecture, uploadLecturePdf } from '../../services/api'
import type { Lecture } from '../../types/contracts'
import { PdfViewer } from './PdfViewer'

const MAX_PDF_BYTES = 50 * 1024 * 1024

export function LecturePage() {
  const { lectureId = '' } = useParams()
  const inputRef = useRef<HTMLInputElement>(null)
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingError, setLoadingError] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadSuccess, setUploadSuccess] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [pdfRevision, setPdfRevision] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadingError('')
    setLecture(null)
    getLecture(lectureId)
      .then((item) => { if (active) setLecture(item) })
      .catch((cause: unknown) => { if (active) setLoadingError(cause instanceof Error ? cause.message : 'Could not load this lecture.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [lectureId])

  const updateSlideCount = useCallback((count: number) => {
    setLecture((current) => current && current.slideCount !== count ? { ...current, slideCount: count } : current)
    updateLecture(lectureId, { slideCount: count })
      .then(setLecture)
      .catch(() => setUploadError('The slide count could not be saved. It will be checked again when this presentation opens.'))
  }, [lectureId])

  function chooseFile(file?: File) {
    setFileError('')
    setUploadError('')
    setUploadSuccess(false)
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.pdf') || (file.type && !['application/pdf', 'application/octet-stream'].includes(file.type))) {
      setSelectedFile(null)
      setFileError('Choose a file with the PDF type.')
      return
    }
    if (file.size > MAX_PDF_BYTES) {
      setSelectedFile(null)
      setFileError('This PDF is larger than 50 MB. Choose a smaller file.')
      return
    }
    setSelectedFile(file)
  }

  async function handleUpload() {
    if (!selectedFile || uploading) return
    setUploadError('')
    setFileError('')
    setUploading(true)
    try {
      const signature = new Uint8Array(await selectedFile.slice(0, 5).arrayBuffer())
      if (String.fromCharCode(...signature) !== '%PDF-') {
        setFileError('This file does not contain a PDF document.')
        return
      }
      const saved = await uploadLecturePdf(lectureId, selectedFile)
      setLecture(saved)
      setSelectedFile(null)
      setUploadSuccess(true)
      setPdfRevision((revision) => revision + 1)
      if (inputRef.current) inputRef.current.value = ''
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : 'The presentation could not be uploaded.')
    } finally {
      setUploading(false)
    }
  }

  if (loading) return <main className="app-shell"><div className="loading-panel" role="status">Loading lecture…</div></main>
  if (loadingError || !lecture) return <main className="app-shell"><div className="topbar"><Link className="brand" to="/"><span className="brand-mark"><BookOpenText size={19} /></span><span>Caption the Pointer</span></Link></div><div className="form-page"><div className="alert alert-error" role="alert"><CircleAlert size={18} />{loadingError || 'Lecture not found.'}</div><Link className="back-link" to="/"><ArrowLeft size={16} /> All lectures</Link></div></main>

  return (
    <main className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/"><span className="brand-mark"><BookOpenText size={19} /></span><span>Caption the Pointer</span></Link>
        <Link className="back-link topbar-back" to="/"><ArrowLeft size={16} /> All lectures</Link>
      </header>
      <section className="lecture-page-content">
        <div className="lecture-title-row">
          <div>
            <p className="eyebrow">{lecture.subject.toUpperCase()}</p>
            <h1>{lecture.title}</h1>
            <p className="page-intro">{lecture.lecturer ? `${lecture.lecturer} · ` : ''}{lecture.pdfUrl ? `${lecture.slideCount} slides` : 'Presentation not uploaded'}</p>
          </div>
          {lecture.pdfUrl && <div className="lecture-actions"><Link className="button button-primary" to={`/lectures/${lecture.id}/studio`}><Mic2 size={16} /> Recording studio</Link><button className="button button-secondary" type="button" onClick={() => inputRef.current?.click()}><RotateCcw size={16} /> Replace PDF</button></div>}
        </div>

        {!lecture.pdfUrl && (
          <section className="upload-section" aria-labelledby="upload-title">
            <div className="upload-heading"><div><p className="eyebrow">LECTURE SETUP · 2 OF 2</p><h2 id="upload-title">Add your presentation</h2><p>Upload a PDF to preview the original slides and move between pages.</p></div></div>
            <div className={`drop-zone ${dragging ? 'is-dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files[0]) }}>
              <span className="upload-icon"><FileUp size={21} /></span>
              <strong>Drop your PDF here</strong>
              <span>or select a file from your computer</span>
              <button className="button button-secondary" type="button" onClick={() => inputRef.current?.click()}>Choose PDF</button>
              <small>PDF files up to 50 MB</small>
            </div>
          </section>
        )}

        <input ref={inputRef} className="visually-hidden" type="file" accept="application/pdf,.pdf" onChange={(event) => chooseFile(event.currentTarget.files?.[0])} aria-label="Choose presentation PDF" />
        {selectedFile && (
          <div className="selected-file" role="status"><span><FileUp size={17} />{selectedFile.name} <small>{formatBytes(selectedFile.size)}</small></span><button className="button button-primary" type="button" disabled={uploading} onClick={handleUpload}>{uploading ? <><LoaderCircle className="spin" size={16} /> Uploading…</> : 'Upload presentation'}</button></div>
        )}
        {fileError && <div className="alert alert-error" role="alert"><CircleAlert size={18} />{fileError}</div>}
        {uploadError && <div className="alert alert-error" role="alert"><CircleAlert size={18} />{uploadError}</div>}
        {uploadSuccess && <div className="alert alert-success" role="status"><Check size={18} />Presentation uploaded and saved.</div>}

        {lecture.pdfUrl && <PdfViewer key={pdfRevision} url={lecture.pdfUrl} lectureTitle={lecture.title} onPageCount={updateSlideCount} />}
      </section>
    </main>
  )
}

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

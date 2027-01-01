import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import * as pdfjs from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { normalizePointer } from '../recording/pointerCapture'
import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import { PointerReplayCanvas } from '../playback/PointerReplayCanvas'
import { fitPageScale } from './pdfSizing'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

interface PdfViewerProps {
  url: string
  lectureTitle: string
  onPageCount: (count: number) => void
  onSlideChange?: (slideNumber: number) => void
  trackingEnabled?: boolean
  onPointerEvent?: (x: number, y: number, eventType: 'move' | 'click') => void
  controlledPageNumber?: number
  onBrowsePage?: (pageNumber: number) => void
  pointerReplay?: {
    audioRef: RefObject<HTMLAudioElement | null>
    pointerEvents: RecordingPointerEvent[]
    slideChanges: RecordingSlideChange[]
    initialSlideNumber?: number
    eventDurationMs: number
  }
}

export function PdfViewer({ url, lectureTitle, onPageCount, onSlideChange, trackingEnabled = false, onPointerEvent, controlledPageNumber, onBrowsePage, pointerReplay }: PdfViewerProps) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [loadingError, setLoadingError] = useState('')
  const [rendering, setRendering] = useState(true)
  const [replayPageNumber, setReplayPageNumber] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    setDocument(null)
    setLoadingError('')
    setRendering(true)
    const task = pdfjs.getDocument(url)
    task.promise
      .then((pdf) => {
        if (!active) { void pdf.destroy(); return }
        setDocument(pdf)
        setPageNumber((current) => Math.min(current, pdf.numPages))
        onPageCount(pdf.numPages)
      })
      .catch((cause: unknown) => {
        if (active) setLoadingError(cause instanceof Error ? cause.message : 'This PDF could not be opened.')
      })
      .finally(() => { if (active) setRendering(false) })
    return () => {
      active = false
      void task.destroy()
    }
  }, [url, onPageCount])

  const controlledPage = controlledPageNumber === undefined ? pageNumber : Math.max(1, Math.min(document?.numPages ?? controlledPageNumber, controlledPageNumber))
  const displayedPage = pointerReplay && replayPageNumber !== null
    ? Math.max(1, Math.min(document?.numPages ?? replayPageNumber, replayPageNumber))
    : controlledPage
  const canNavigate = controlledPageNumber === undefined || !!onBrowsePage
  function navigate(page: number) {
    if (onBrowsePage) onBrowsePage(page)
    else setPageNumber(page)
  }
  const onReplaySlideChange = useCallback((number: number) => {
    setReplayPageNumber((current) => current === number ? current : number)
  }, [])
  useEffect(() => {
    if (!pointerReplay) setReplayPageNumber(null)
  }, [pointerReplay])
  useEffect(() => { if (canNavigate) onSlideChange?.(pageNumber) }, [pageNumber, onSlideChange, canNavigate])

  if (loadingError) return <div className="pdf-error" role="alert">Could not render this PDF: {loadingError}</div>
  if (!document) return <div className="pdf-loading" role="status">Opening presentation…</div>

  return (
    <div className="pdf-workspace">
      <aside className="slide-rail" aria-label="Presentation slides">
        <div className="slide-rail-heading">SLIDES <span>{document.numPages}</span></div>
        <div className="slide-thumbnails">
          {Array.from({ length: document.numPages }, (_, index) => {
            const number = index + 1
            return <SlideThumbnail key={number} pdf={document} pageNumber={number} active={displayedPage === number} disabled={!canNavigate} onClick={() => navigate(number)} />
          })}
        </div>
      </aside>
      <section className="slide-stage" aria-label="Slide preview">
        <div className="slide-stage-top"><strong>{lectureTitle}</strong><span>Slide {displayedPage} of {document.numPages}</span></div>
        <div className="slide-canvas-wrap">
          {rendering && <span className="canvas-loading" role="status">Rendering slide…</span>}
          <MainPageCanvas pdf={document} pageNumber={displayedPage} onRenderingChange={setRendering} trackingEnabled={trackingEnabled} onPointerEvent={onPointerEvent} pointerReplay={pointerReplay} onPlaybackSlideChange={onReplaySlideChange} />
        </div>
        {canNavigate && <div className="slide-navigation">
          <button className="button button-secondary" type="button" onClick={() => navigate(Math.max(1, displayedPage - 1))} disabled={displayedPage <= 1}>Previous</button>
          <span>Page {displayedPage} / {document.numPages}</span>
          <button className="button button-secondary" type="button" onClick={() => navigate(Math.min(document.numPages, displayedPage + 1))} disabled={displayedPage >= document.numPages}>Next</button>
        </div>}
      </section>
    </div>
  )
}

function MainPageCanvas({ pdf, pageNumber, onRenderingChange, trackingEnabled, onPointerEvent, pointerReplay, onPlaybackSlideChange }: { pdf: PDFDocumentProxy; pageNumber: number; onRenderingChange: (value: boolean) => void; trackingEnabled: boolean; onPointerEvent?: PdfViewerProps['onPointerEvent']; pointerReplay?: PdfViewerProps['pointerReplay']; onPlaybackSlideChange: (slideNumber: number) => void }) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    let task: RenderTask | undefined
    let active = true
    const render = async () => {
      onRenderingChange(true)
      const page = await pdf.getPage(pageNumber)
      const wrapper = wrapperRef.current
      const canvas = canvasRef.current
      if (!wrapper || !canvas || !active) return
      task?.cancel()
      const base = page.getViewport({ scale: 1 })
      const stage = wrapper.parentElement
      const stageStyles = stage ? window.getComputedStyle(stage) : null
      const verticalPadding = stageStyles
        ? Number.parseFloat(stageStyles.paddingTop) + Number.parseFloat(stageStyles.paddingBottom)
        : 0
      const availableHeight = stage ? stage.clientHeight - verticalPadding : 0
      const boundedHeight = availableHeight > 0 ? availableHeight : base.height * 1.65
      const scale = fitPageScale(base.width, base.height, wrapper.clientWidth, boundedHeight, 1.65)
      if (scale <= 0) return
      task = await paintPage(page, canvas, scale)
      setCanvasSize({ width: canvas.clientWidth, height: canvas.clientHeight })
      await task.promise
      if (active) onRenderingChange(false)
    }
    const wrapper = wrapperRef.current
    const resizeTarget = wrapper?.parentElement ?? wrapper
    const observer = resizeTarget ? new ResizeObserver(() => render().catch(() => { if (active) onRenderingChange(false) })) : null
    if (resizeTarget) observer?.observe(resizeTarget)
    render().catch(() => { if (active) onRenderingChange(false) })
    return () => { active = false; observer?.disconnect(); task?.cancel() }
  }, [pdf, pageNumber, onRenderingChange])

  function capture(event: ReactPointerEvent<HTMLDivElement>, eventType: 'move' | 'click') {
    if (!trackingEnabled || !onPointerEvent) return
    if (eventType === 'click' && event.button !== 0) return
    const rect = overlayRef.current?.getBoundingClientRect()
    if (!rect) return
    const point = normalizePointer(event.clientX, event.clientY, rect)
    if (point) onPointerEvent(point.x, point.y, eventType)
  }

  return (
    <div className="main-page-frame" ref={wrapperRef}>
      <div className="slide-live-surface" style={{ width: canvasSize.width || undefined, height: canvasSize.height || undefined }}>
        <canvas ref={canvasRef} aria-label={`Slide ${pageNumber}`} />
        {trackingEnabled && <div ref={overlayRef} className="pointer-capture-overlay" aria-label="Pointer tracking slide area" onPointerMove={(event) => capture(event, 'move')} onPointerDown={(event) => capture(event, 'click')} />}
        {pointerReplay && <PointerReplayCanvas audioRef={pointerReplay.audioRef} pointerEvents={pointerReplay.pointerEvents} slideChanges={pointerReplay.slideChanges} initialSlideNumber={pointerReplay.initialSlideNumber ?? 1} eventDurationMs={pointerReplay.eventDurationMs} onSlideChange={onPlaybackSlideChange} />}
      </div>
    </div>
  )
}

function SlideThumbnail({ pdf, pageNumber, active, disabled, onClick }: { pdf: PDFDocumentProxy; pageNumber: number; active: boolean; disabled: boolean; onClick: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let activeEffect = true
    let task: RenderTask | undefined
    let page: PDFPageProxy | undefined
    let cleanupObserver: () => void = () => {}
    const canvas = canvasRef.current
    const button = canvas?.parentElement
    const render = async () => {
      if (!page || !canvas || !button || !activeEffect) return
      task?.cancel()
      const base = page.getViewport({ scale: 1 })
      const styles = window.getComputedStyle(button)
      const horizontalPadding = Number.parseFloat(styles.paddingLeft) + Number.parseFloat(styles.paddingRight)
      const availableWidth = Math.max(0, button.clientWidth - horizontalPadding)
      const scale = fitPageScale(base.width, base.height, availableWidth, 96, 0.19)
      if (scale <= 0) return
      task = await paintPage(page, canvas, scale)
      await task.promise
    }
    pdf.getPage(pageNumber)
      .then((loadedPage) => {
        if (!activeEffect) return
        page = loadedPage
        const observer = button ? new ResizeObserver(() => { void render().catch(() => undefined) }) : null
        if (button) observer?.observe(button)
        void render().catch(() => undefined)
        cleanupObserver = () => observer?.disconnect()
      })
      .catch(() => undefined)
    return () => { activeEffect = false; cleanupObserver(); task?.cancel() }
  }, [pdf, pageNumber])

  return (
    <button className={`thumbnail-button ${active ? 'is-active' : ''}`} type="button" onClick={onClick} disabled={disabled} aria-current={active ? 'page' : undefined} aria-label={`Go to slide ${pageNumber}`}>
      <canvas ref={canvasRef} />
      <span>{pageNumber}</span>
    </button>
  )
}

async function paintPage(page: PDFPageProxy, canvas: HTMLCanvasElement, scale: number) {
  const viewport = page.getViewport({ scale })
  const pixelRatio = window.devicePixelRatio || 1
  canvas.width = Math.floor(viewport.width * pixelRatio)
  canvas.height = Math.floor(viewport.height * pixelRatio)
  canvas.style.width = `${Math.floor(viewport.width)}px`
  canvas.style.height = `${Math.floor(viewport.height)}px`
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas rendering is unavailable')
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  return page.render({ canvasContext: context, viewport })
}

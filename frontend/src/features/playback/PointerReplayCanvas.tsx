import { useEffect, useRef, type RefObject } from 'react'
import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import { audioTimeToEventTime } from '../recording/audioEventTimeline'
import { getPointerVisualFrame, mapNormalizedPointerToCanvas, POINTER_TRAIL_WINDOW_MS } from './pointerVisualization'

interface PointerReplayCanvasProps {
  audioRef: RefObject<HTMLAudioElement | null>
  pointerEvents: RecordingPointerEvent[]
  slideChanges: RecordingSlideChange[]
  initialSlideNumber: number
  eventDurationMs: number
  onSlideChange: (slideNumber: number) => void
}

/** A small, independent render loop keeps pointer frames out of the React render cycle. */
export function PointerReplayCanvas({
  audioRef,
  pointerEvents,
  slideChanges,
  initialSlideNumber,
  eventDurationMs,
  onSlideChange,
}: PointerReplayCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    const audio = audioRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !audio) return

    let frameId: number | null = null
    let previousSlide = -1

    const draw = () => {
      const bounds = canvas.getBoundingClientRect()
      if (bounds.width <= 0 || bounds.height <= 0) return
      const pixelRatio = window.devicePixelRatio || 1
      const width = Math.round(bounds.width * pixelRatio)
      const height = Math.round(bounds.height * pixelRatio)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      context.clearRect(0, 0, bounds.width, bounds.height)

      const timeMs = audioTimeToEventTime(audio.currentTime * 1000, {
        audioDurationMs: audio.duration * 1000,
        eventDurationMs,
      })
      const visual = getPointerVisualFrame(timeMs, slideChanges, pointerEvents, initialSlideNumber)
      if (visual.slideNumber !== previousSlide) {
        previousSlide = visual.slideNumber
        onSlideChange(visual.slideNumber)
      }

      const pointAt = (point: { x: number; y: number }) => mapNormalizedPointerToCanvas(point, bounds.width, bounds.height)

      for (const segment of visual.trailSegments) {
        const age = Math.max(0, timeMs - segment.to.timestampMs)
        const opacity = 0.58 * (1 - age / POINTER_TRAIL_WINDOW_MS)
        if (opacity <= 0) continue
        const from = pointAt(segment.from)
        const to = pointAt(segment.to)
        context.beginPath()
        context.moveTo(from.x, from.y)
        context.lineTo(to.x, to.y)
        context.lineCap = 'round'
        context.lineJoin = 'round'
        context.lineWidth = 3
        context.strokeStyle = `rgba(47, 111, 100, ${opacity})`
        context.stroke()
      }

      for (const point of visual.trail) {
        const age = Math.max(0, timeMs - point.timestampMs)
        const opacity = 0.72 * (1 - age / POINTER_TRAIL_WINDOW_MS)
        if (opacity <= 0) continue
        const pointAtCanvas = pointAt(point)
        context.beginPath()
        context.arc(pointAtCanvas.x, pointAtCanvas.y, 3.2, 0, Math.PI * 2)
        context.fillStyle = `rgba(47, 111, 100, ${opacity})`
        context.fill()
      }

      if (visual.pointer) {
        const pointAtCanvas = pointAt(visual.pointer)
        const { x, y } = pointAtCanvas
        context.beginPath()
        context.arc(x, y, visual.click ? 13 : 8, 0, Math.PI * 2)
        context.fillStyle = visual.click ? 'rgba(164, 54, 46, 0.2)' : 'rgba(47, 111, 100, 0.18)'
        context.fill()
        context.beginPath()
        context.arc(x, y, 4.5, 0, Math.PI * 2)
        context.fillStyle = visual.click ? '#a4362e' : '#2f6f64'
        context.fill()
        context.lineWidth = 2
        context.strokeStyle = '#ffffff'
        context.stroke()

        if (visual.click) {
          const age = Math.max(0, timeMs - visual.click.timestampMs)
          const opacity = 1 - age / 550
          context.beginPath()
          context.arc(x, y, 9 + age / 35, 0, Math.PI * 2)
          context.lineWidth = 2
          context.strokeStyle = `rgba(164, 54, 46, ${opacity})`
          context.stroke()
        }
      }
    }

    const animate = () => {
      draw()
      if (!audio.paused && !audio.ended) frameId = window.requestAnimationFrame(animate)
      else frameId = null
    }
    const stopLoop = () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId)
      frameId = null
      draw()
    }
    const startLoop = () => {
      if (frameId === null) frameId = window.requestAnimationFrame(animate)
    }
    const resizeObserver = new ResizeObserver(draw)
    resizeObserver.observe(canvas)
    audio.addEventListener('play', startLoop)
    audio.addEventListener('pause', stopLoop)
    audio.addEventListener('ended', stopLoop)
    audio.addEventListener('seeking', draw)
    audio.addEventListener('seeked', draw)
    audio.addEventListener('timeupdate', draw)
    audio.addEventListener('ratechange', draw)
    draw()
    if (!audio.paused && !audio.ended) startLoop()

    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId)
      resizeObserver.disconnect()
      audio.removeEventListener('play', startLoop)
      audio.removeEventListener('pause', stopLoop)
      audio.removeEventListener('ended', stopLoop)
      audio.removeEventListener('seeking', draw)
      audio.removeEventListener('seeked', draw)
      audio.removeEventListener('timeupdate', draw)
      audio.removeEventListener('ratechange', draw)
    }
  }, [audioRef, eventDurationMs, initialSlideNumber, onSlideChange, pointerEvents, slideChanges])

  return <canvas ref={canvasRef} className="pointer-replay-canvas" aria-hidden="true" />
}

import { describe, expect, it } from 'vitest'
import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'
import {
  getPointerVisualFrame,
  getSlideNumberAtTime,
  mapNormalizedPointerToCanvas,
} from './pointerVisualization'

const slideChanges: RecordingSlideChange[] = [
  { timestampMs: 0, previousSlideNumber: null, slideNumber: 1 },
  { timestampMs: 1000, previousSlideNumber: 1, slideNumber: 2 },
]

function move(timestampMs: number, x: number, slideNumber = 1): RecordingPointerEvent {
  return { timestampMs, slideNumber, x, y: 0.4, eventType: 'move' }
}

function click(timestampMs: number, x: number, slideNumber = 1): RecordingPointerEvent {
  return { timestampMs, slideNumber, x, y: 0.4, eventType: 'click' }
}

describe('recorded pointer visualization', () => {
  it('uses the exact pointer sample at its recorded playback time', () => {
    expect(getPointerVisualFrame(100, slideChanges, [move(100, 0.25)]).pointer).toEqual({ x: 0.25, y: 0.4 })
  })

  it('interpolates only between adjacent move samples on the same slide across a short gap', () => {
    const events = [move(100, 0.2), move(200, 0.8)]
    expect(getPointerVisualFrame(150, slideChanges, events).pointer).toEqual({ x: 0.5, y: 0.4 })
    expect(getPointerVisualFrame(200, slideChanges, events).pointer).toEqual({ x: 0.8, y: 0.4 })
  })

  it('accepts the maximum interpolation gap and rejects the next millisecond', () => {
    expect(getPointerVisualFrame(225, slideChanges, [move(100, 0.2), move(350, 0.8)]).pointer)
      .toEqual({ x: 0.5, y: 0.4 })
    expect(getPointerVisualFrame(225, slideChanges, [move(100, 0.2), move(351, 0.8)]).pointer)
      .toEqual({ x: 0.2, y: 0.4 })
  })

  it('does not interpolate across long gaps, clicks, or slide changes', () => {
    expect(getPointerVisualFrame(200, slideChanges, [move(100, 0.2), move(400, 0.8)]).pointer)
      .toEqual({ x: 0.2, y: 0.4 })
    expect(getPointerVisualFrame(150, slideChanges, [move(100, 0.2), click(175, 0.5), move(200, 0.8)]).pointer)
      .toEqual({ x: 0.2, y: 0.4 })
    expect(getPointerVisualFrame(200, slideChanges, [move(100, 0.2), click(175, 0.5), move(200, 0.8)]).trailSegments)
      .toEqual([])
    const changedSlides: RecordingSlideChange[] = [
      { timestampMs: 0, previousSlideNumber: null, slideNumber: 1 },
      { timestampMs: 150, previousSlideNumber: 1, slideNumber: 2 },
    ]
    expect(getPointerVisualFrame(175, changedSlides, [move(100, 0.2), move(200, 0.8, 2)]))
      .toMatchObject({ slideNumber: 2, pointer: null, trail: [] })
  })

  it('shows an actual click with its captured location for a brief interval', () => {
    const events = [click(400, 0.63)]
    expect(getPointerVisualFrame(400, slideChanges, events)).toMatchObject({
      pointer: { x: 0.63, y: 0.4 },
      click: events[0],
    })
    expect(getPointerVisualFrame(951, slideChanges, events).click).toBeNull()
  })

  it('switches slide state at the recorded transition and does not carry the old slide pointer', () => {
    const events = [move(900, 0.3), move(1100, 0.7, 2)]
    expect(getSlideNumberAtTime(999, slideChanges)).toBe(1)
    expect(getSlideNumberAtTime(1000, slideChanges)).toBe(2)
    expect(getPointerVisualFrame(1000, slideChanges, events)).toMatchObject({ slideNumber: 2, pointer: null, trail: [] })
    expect(getPointerVisualFrame(1100, slideChanges, events).pointer).toEqual({ x: 0.7, y: 0.4 })
  })

  it('returns deterministic states for seeking and a paused playhead', () => {
    const events = [move(100, 0.2), move(200, 0.6)]
    const pausedFrame = getPointerVisualFrame(150, slideChanges, events)
    expect(getPointerVisualFrame(150, slideChanges, events)).toEqual(pausedFrame)
    expect(getPointerVisualFrame(200, slideChanges, events).pointer).toEqual({ x: 0.6, y: 0.4 })
    expect(getPointerVisualFrame(150, slideChanges, events).pointer).toEqual({ x: 0.4, y: 0.4 })
  })

  it('handles empty and sparse event data without making a path through missing activity', () => {
    expect(getPointerVisualFrame(500, slideChanges, []).pointer).toBeNull()
    const frame = getPointerVisualFrame(250, slideChanges, [move(100, 0.2), move(400, 0.8)])
    expect(frame.pointer).toEqual({ x: 0.2, y: 0.4 })
    expect(frame.trailSegments).toEqual([])
  })

  it('maps normalized slide coordinates to the current canvas size after resizing', () => {
    expect(mapNormalizedPointerToCanvas({ x: 0.25, y: 0.6 }, 800, 450)).toEqual({ x: 200, y: 270 })
    expect(mapNormalizedPointerToCanvas({ x: 0.25, y: 0.6 }, 1200, 675)).toEqual({ x: 300, y: 405 })
    expect(mapNormalizedPointerToCanvas({ x: 1.2, y: -0.2 }, 100, 100)).toEqual({ x: 100, y: 0 })
  })
})

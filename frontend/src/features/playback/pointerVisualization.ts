import type { RecordingPointerEvent, RecordingSlideChange } from '../recording/contracts'

export const MAX_POINTER_INTERPOLATION_GAP_MS = 250
export const POINTER_TRAIL_WINDOW_MS = 1600
export const POINTER_CLICK_FLASH_MS = 550

export interface PointerCoordinate {
  x: number
  y: number
}

export interface PointerTrailSegment {
  from: RecordingPointerEvent
  to: RecordingPointerEvent
}

export interface PointerVisualFrame {
  timestampMs: number
  slideNumber: number
  pointer: PointerCoordinate | null
  click: RecordingPointerEvent | null
  trail: RecordingPointerEvent[]
  trailSegments: PointerTrailSegment[]
}

export function mapNormalizedPointerToCanvas(
  pointer: PointerCoordinate,
  width: number,
  height: number,
): PointerCoordinate {
  return {
    x: Math.min(1, Math.max(0, pointer.x)) * Math.max(0, width),
    y: Math.min(1, Math.max(0, pointer.y)) * Math.max(0, height),
  }
}

export function getSlideNumberAtTime(
  timestampMs: number,
  slideChanges: RecordingSlideChange[],
  initialSlideNumber = 1,
): number {
  const index = upperBoundSlides(slideChanges, timestampMs) - 1
  return index < 0 ? initialSlideNumber : slideChanges[index].slideNumber
}

/** Selects exact captured data and only interpolates a short, uninterrupted pair of move samples. */
export function getPointerVisualFrame(
  timestampMs: number,
  slideChanges: RecordingSlideChange[],
  pointerEvents: RecordingPointerEvent[],
  initialSlideNumber = 1,
): PointerVisualFrame {
  const time = Math.max(0, timestampMs)
  const slideNumber = getSlideNumberAtTime(time, slideChanges, initialSlideNumber)
  const slideEntryTime = lastSlideEntryTime(time, slideChanges, slideNumber)
  const trailStart = lowerBoundPointers(pointerEvents, Math.max(slideEntryTime, time - POINTER_TRAIL_WINDOW_MS))
  const trailEnd = upperBoundPointers(pointerEvents, time)
  const trail = pointerEvents.slice(trailStart, trailEnd).filter((event) =>
    event.slideNumber === slideNumber
    && event.eventType === 'move',
  )

  const trailSegments: PointerTrailSegment[] = []
  for (let index = Math.max(1, trailStart); index < trailEnd; index += 1) {
    const from = pointerEvents[index - 1]
    const to = pointerEvents[index]
    if (
      from.eventType === 'move'
      && to.eventType === 'move'
      && from.slideNumber === slideNumber
      && to.slideNumber === slideNumber
      && from.timestampMs >= Math.max(slideEntryTime, time - POINTER_TRAIL_WINDOW_MS)
      && to.timestampMs <= time
      && to.timestampMs - from.timestampMs <= MAX_POINTER_INTERPOLATION_GAP_MS
      && !hasSlideChangeBetween(from.timestampMs, to.timestampMs, slideChanges)
    ) trailSegments.push({ from, to })
  }

  const previousIndex = upperBoundPointers(pointerEvents, time) - 1
  const previous = previousIndex >= 0 ? pointerEvents[previousIndex] : null
  const validPrevious = previous
    && previous.slideNumber === slideNumber
    && previous.timestampMs >= slideEntryTime
    ? previous
    : null
  const next = previousIndex + 1 < pointerEvents.length ? pointerEvents[previousIndex + 1] : null

  let pointer: PointerCoordinate | null = validPrevious
    ? { x: validPrevious.x, y: validPrevious.y }
    : null
  if (
    validPrevious?.eventType === 'move'
    && next?.eventType === 'move'
    && next.slideNumber === slideNumber
    && next.timestampMs - validPrevious.timestampMs <= MAX_POINTER_INTERPOLATION_GAP_MS
    && time >= validPrevious.timestampMs
    && time <= next.timestampMs
    && !hasSlideChangeBetween(validPrevious.timestampMs, next.timestampMs, slideChanges)
  ) {
    const progress = (time - validPrevious.timestampMs) / (next.timestampMs - validPrevious.timestampMs)
    pointer = {
      x: validPrevious.x + (next.x - validPrevious.x) * progress,
      y: validPrevious.y + (next.y - validPrevious.y) * progress,
    }
  }

  const click = validPrevious?.eventType === 'click'
    && time - validPrevious.timestampMs <= POINTER_CLICK_FLASH_MS
    ? validPrevious
    : null

  return { timestampMs: time, slideNumber, pointer, click, trail, trailSegments }
}

function lastSlideEntryTime(
  timestampMs: number,
  slideChanges: RecordingSlideChange[],
  slideNumber: number,
): number {
  const currentIndex = upperBoundSlides(slideChanges, timestampMs) - 1
  for (let index = currentIndex; index >= 0; index -= 1) {
    if (slideChanges[index].slideNumber !== slideNumber) {
      return slideChanges[index + 1]?.timestampMs ?? 0
    }
  }
  return currentIndex >= 0 ? slideChanges[0].timestampMs : 0
}

function hasSlideChangeBetween(
  startMs: number,
  endMs: number,
  slideChanges: RecordingSlideChange[],
): boolean {
  return upperBoundSlides(slideChanges, endMs) > upperBoundSlides(slideChanges, startMs)
}

function lowerBoundPointers(events: RecordingPointerEvent[], target: number): number {
  let low = 0
  let high = events.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (events[middle].timestampMs < target) low = middle + 1
    else high = middle
  }
  return low
}

function upperBoundPointers(events: RecordingPointerEvent[], target: number): number {
  let low = 0
  let high = events.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (events[middle].timestampMs <= target) low = middle + 1
    else high = middle
  }
  return low
}

function upperBoundSlides(events: RecordingSlideChange[], target: number): number {
  let low = 0
  let high = events.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (events[middle].timestampMs <= target) low = middle + 1
    else high = middle
  }
  return low
}

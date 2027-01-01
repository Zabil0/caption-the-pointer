export interface SlideRect {
  left: number
  top: number
  width: number
  height: number
}

export interface NormalizedPointer {
  x: number
  y: number
}

export const POINTER_SAMPLE_INTERVAL_MS = 50
export const POINTER_SAMPLE_MIN_DISTANCE = 0.002

export function normalizePointer(clientX: number, clientY: number, rect: SlideRect): NormalizedPointer | null {
  if (rect.width <= 0 || rect.height <= 0) return null
  const localX = clientX - rect.left
  const localY = clientY - rect.top
  if (localX < 0 || localY < 0 || localX > rect.width || localY > rect.height) return null
  return {
    x: Math.min(1, Math.max(0, localX / rect.width)),
    y: Math.min(1, Math.max(0, localY / rect.height)),
  }
}

export class PointerSampler {
  private lastAt = Number.NEGATIVE_INFINITY
  private lastX = Number.NaN
  private lastY = Number.NaN

  constructor(
    private readonly intervalMs = POINTER_SAMPLE_INTERVAL_MS,
    private readonly minDistance = POINTER_SAMPLE_MIN_DISTANCE,
  ) {}

  shouldRecord(timestampMs: number, x: number, y: number, eventType: 'move' | 'click'): boolean {
    if (eventType === 'click') {
      this.lastAt = timestampMs
      this.lastX = x
      this.lastY = y
      return true
    }
    if (timestampMs - this.lastAt < this.intervalMs) return false
    if (Number.isFinite(this.lastX) && Math.hypot(x - this.lastX, y - this.lastY) < this.minDistance) return false
    this.lastAt = timestampMs
    this.lastX = x
    this.lastY = y
    return true
  }
}

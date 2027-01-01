export type ClockState = 'idle' | 'recording' | 'paused' | 'stopped'

/** Monotonic active-time clock. Paused wall time never enters the lecture timeline. */
export class RecordingClock {
  private startedAt = 0
  private pausedAt: number | null = null
  private pausedTotal = 0
  private stoppedAt: number | null = null
  private currentState: ClockState = 'idle'

  constructor(private readonly now: () => number = () => performance.now()) {}

  get state(): ClockState { return this.currentState }
  get isRunning(): boolean { return this.currentState === 'recording' }

  start(): void {
    if (this.currentState !== 'idle') throw new Error('The recording clock has already started')
    this.startedAt = this.now()
    this.currentState = 'recording'
  }

  pause(): void {
    if (this.currentState !== 'recording') return
    this.pausedAt = this.now()
    this.currentState = 'paused'
  }

  resume(): void {
    if (this.currentState !== 'paused' || this.pausedAt === null) return
    this.pausedTotal += this.now() - this.pausedAt
    this.pausedAt = null
    this.currentState = 'recording'
  }

  stop(): number {
    if (this.currentState === 'idle') return 0
    if (this.currentState === 'stopped') return this.elapsedMs()
    if (this.currentState === 'recording') this.pause()
    this.stoppedAt = this.pausedAt
    this.currentState = 'stopped'
    return this.elapsedMs()
  }

  elapsedMs(): number {
    if (this.currentState === 'idle') return 0
    const end = this.currentState === 'recording'
      ? this.now()
      : this.currentState === 'paused'
        ? this.pausedAt ?? this.now()
        : this.stoppedAt ?? this.now()
    return Math.max(0, end - this.startedAt - this.pausedTotal)
  }
}

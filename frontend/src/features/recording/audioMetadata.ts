/** Reads container duration without decoding the complete recording into memory. */
export function getAudioDurationMs(blob: Blob, timeoutMs = 8000): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return Promise.resolve(null)
  return new Promise((resolve) => {
    const audio = document.createElement('audio')
    const url = URL.createObjectURL(blob)
    let settled = false
    const timeout = window.setTimeout(() => finish(null), timeoutMs)
    const finish = (durationMs: number | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      audio.removeEventListener('loadedmetadata', onMetadata)
      audio.removeEventListener('error', onError)
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      resolve(durationMs)
    }
    const onMetadata = () => finish(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : null)
    const onError = () => finish(null)
    audio.preload = 'metadata'
    audio.addEventListener('loadedmetadata', onMetadata, { once: true })
    audio.addEventListener('error', onError, { once: true })
    audio.src = url
    audio.load()
  })
}

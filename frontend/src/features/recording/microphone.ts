export interface MicrophoneDevice {
  deviceId: string
  label: string
}

export type MicrophoneProblem = 'permission-denied' | 'not-found' | 'in-use' | 'unsupported' | 'unknown'

export class MicrophoneError extends Error {
  constructor(readonly problem: MicrophoneProblem, message: string) {
    super(message)
    this.name = 'MicrophoneError'
  }
}

export interface MicrophoneMediaDevices {
  enumerateDevices(): Promise<MediaDeviceInfo[]>
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>
}

export function microphoneProblem(error: unknown): MicrophoneProblem {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'permission-denied'
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') return 'not-found'
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') return 'in-use'
    if (error.name === 'OverconstrainedError') return 'not-found'
  }
  if (error && typeof error === 'object' && 'name' in error) {
    const name = String(error.name)
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'permission-denied'
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'not-found'
    if (name === 'NotReadableError' || name === 'TrackStartError') return 'in-use'
  }
  return 'unknown'
}

export async function listMicrophones(mediaDevices: MicrophoneMediaDevices): Promise<MicrophoneDevice[]> {
  const devices = await mediaDevices.enumerateDevices()
  return devices.filter((device) => device.kind === 'audioinput').map((device, index) => ({
    deviceId: device.deviceId,
    label: device.label || `Microphone ${index + 1}`,
  }))
}

export async function requestMicrophone(mediaDevices: MicrophoneMediaDevices, deviceId?: string): Promise<MediaStream> {
  if (!mediaDevices?.getUserMedia) throw new MicrophoneError('unsupported', 'This browser cannot access a microphone.')
  try {
    return await mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true })
  } catch (error) {
    const problem = microphoneProblem(error)
    const message = problem === 'permission-denied'
      ? 'Microphone access was denied. Allow microphone access in browser settings, then try again.'
      : problem === 'not-found'
        ? 'The selected microphone is not available. Choose another device and try again.'
        : problem === 'in-use'
          ? 'The microphone could not be opened. It may be in use by another application.'
          : 'The microphone could not be opened. Check your device and try again.'
    throw new MicrophoneError(problem, message)
  }
}

import type { RecordingEventBatch, RecordingSession, RecordingSnapshot, RecordingStatus } from './contracts'
import { inspectRecordingEvents } from './eventIntegrity'

const DATABASE_NAME = 'caption-the-pointer-recordings'
const DATABASE_VERSION = 2

interface StoredChunk {
  key: string
  sessionId: string
  index: number
  timestampMs: number
  blob: Blob
}

interface StoredAudio {
  sessionId: string
  blob: Blob
}

export class LocalRecordingStore {
  private databasePromise: Promise<IDBDatabase> | null = null

  private open(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise
    this.databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains('sessions')) database.createObjectStore('sessions', { keyPath: 'id' })
        if (!database.objectStoreNames.contains('audio')) database.createObjectStore('audio', { keyPath: 'sessionId' })
        if (!database.objectStoreNames.contains('chunks')) {
          const chunks = database.createObjectStore('chunks', { keyPath: 'key' })
          chunks.createIndex('sessionId', 'sessionId', { unique: false })
        }
        if (!database.objectStoreNames.contains('eventBatches')) {
          const batches = database.createObjectStore('eventBatches', { keyPath: 'key' })
          batches.createIndex('sessionId', 'sessionId', { unique: false })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('Could not open local recording storage'))
      request.onblocked = () => reject(new Error('Local recording storage is busy in another tab'))
    })
    return this.databasePromise
  }

  async createSession(session: RecordingSession): Promise<void> {
    const database = await this.open()
    await this.write(database, 'sessions', (store) => store.add(session))
  }

  async appendChunk(sessionId: string, index: number, timestampMs: number, blob: Blob): Promise<void> {
    const database = await this.open()
    const chunk: StoredChunk = { key: `${sessionId}:${index}`, sessionId, index, timestampMs, blob }
    await this.write(database, 'chunks', (store) => store.put(chunk))
  }

  async listChunks(sessionId: string): Promise<{ index: number; blob: Blob }[]> {
    const database = await this.open()
    const transaction = database.transaction('chunks', 'readonly')
    const chunks = await this.read<StoredChunk[]>(transaction.objectStore('chunks').index('sessionId').getAll(sessionId))
    await this.completed(transaction)
    return chunks.sort((a, b) => a.index - b.index).map(({ index, blob }) => ({ index, blob }))
  }

  async appendEvents(batch: RecordingEventBatch): Promise<void> {
    const database = await this.open()
    await this.write(database, 'eventBatches', (store) => store.put(batch))
  }

  async updateStatus(sessionId: string, status: RecordingStatus, durationMs: number): Promise<void> {
    const database = await this.open()
    const transaction = database.transaction('sessions', 'readwrite')
    const store = transaction.objectStore('sessions')
    const saved = this.completed(transaction)
    const request = store.get(sessionId)
    request.onsuccess = () => {
      const current = request.result as RecordingSession | undefined
      if (current) store.put({ ...current, status, durationMs })
    }
    await saved
  }

  async finish(sessionId: string, status: 'complete' | 'recovered', durationMs: number, audio: Blob): Promise<void> {
    const database = await this.open()
    const transaction = database.transaction(['sessions', 'chunks', 'audio'], 'readwrite')
    const store = transaction.objectStore('sessions')
    const saved = this.completed(transaction)
    const request = store.get(sessionId)
    request.onsuccess = () => {
      const current = request.result as RecordingSession | undefined
      if (current) {
        const { audio: _oldAudio, ...metadata } = current
        store.put({ ...metadata, status, durationMs })
        transaction.objectStore('audio').put({ sessionId, blob: audio } satisfies StoredAudio)
        const chunks = transaction.objectStore('chunks').index('sessionId').getAll(sessionId)
        chunks.onsuccess = () => {
          for (const chunk of chunks.result as StoredChunk[]) transaction.objectStore('chunks').delete(chunk.key)
        }
      }
      else transaction.abort()
    }
    await saved
  }

  async interruptOpenSessions(lectureId: string): Promise<RecordingSession[]> {
    const database = await this.open()
    const transaction = database.transaction('sessions', 'readwrite')
    const store = transaction.objectStore('sessions')
    const saved = this.completed(transaction)
    let interrupted: RecordingSession[] = []
    const request = store.getAll()
    request.onsuccess = () => {
      interrupted = (request.result as RecordingSession[]).filter((session) => session.lectureId === lectureId && ['recording', 'paused'].includes(session.status))
      for (const session of interrupted) store.put({ ...session, status: 'interrupted' })
    }
    await saved
    return interrupted
  }

  async list(lectureId: string): Promise<RecordingSession[]> {
    const database = await this.open()
    const transaction = database.transaction('sessions', 'readonly')
    const sessions = await this.read<RecordingSession[]>(transaction.objectStore('sessions').getAll())
    await this.completed(transaction)
    return sessions.filter((session) => session.lectureId === lectureId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async snapshot(sessionId: string): Promise<RecordingSnapshot | null> {
    const database = await this.open()
    const transaction = database.transaction(['sessions', 'eventBatches'], 'readonly')
    const session = await this.read<RecordingSession | undefined>(transaction.objectStore('sessions').get(sessionId))
    const batchRequest = transaction.objectStore('eventBatches').index('sessionId').getAll(sessionId)
    const batches = await this.read<RecordingEventBatch[]>(batchRequest)
    await this.completed(transaction)
    if (!session) return null
    const pointerEvents = batches.flatMap((batch) => batch.pointerEvents).sort((a, b) => a.timestampMs - b.timestampMs || (a.sequence ?? 0) - (b.sequence ?? 0))
    const slideChanges = batches.flatMap((batch) => batch.slideChanges).sort((a, b) => a.timestampMs - b.timestampMs || (a.sequence ?? 0) - (b.sequence ?? 0))
    return {
      session,
      pointerEvents,
      slideChanges,
      eventIntegrity: inspectRecordingEvents(sessionId, batches, pointerEvents, slideChanges),
    }
  }

  async getAudio(sessionId: string): Promise<Blob | null> {
    const database = await this.open()
    const transaction = database.transaction('audio', 'readonly')
    const stored = await this.read<StoredAudio | undefined>(transaction.objectStore('audio').get(sessionId))
    await this.completed(transaction)
    return stored?.blob ?? null
  }

  async recover(sessionId: string): Promise<RecordingSession> {
    const database = await this.open()
    const transaction = database.transaction(['sessions', 'chunks'], 'readonly')
    const session = await this.read<RecordingSession | undefined>(transaction.objectStore('sessions').get(sessionId))
    const chunks = await this.read<StoredChunk[]>(transaction.objectStore('chunks').index('sessionId').getAll(sessionId))
    await this.completed(transaction)
    if (!session) throw new Error('The interrupted recording could not be found')
    chunks.sort((a, b) => a.index - b.index)
    if (chunks.every((chunk) => chunk.blob.size === 0)) {
      throw new Error('No saved audio chunks were found. This recording cannot be recovered.')
    }
    const audio = new Blob(chunks.map((chunk) => chunk.blob), { type: session.mimeType })
    await this.finish(sessionId, 'recovered', session.durationMs, audio)
    return { ...session, status: 'recovered', audio }
  }

  async remove(sessionId: string): Promise<void> {
    const database = await this.open()
    const transaction = database.transaction(['sessions', 'chunks', 'eventBatches', 'audio'], 'readwrite')
    const saved = this.completed(transaction)
    transaction.objectStore('sessions').delete(sessionId)
    transaction.objectStore('audio').delete(sessionId)
    const chunksRequest = transaction.objectStore('chunks').index('sessionId').getAll(sessionId)
    chunksRequest.onsuccess = () => {
      for (const chunk of chunksRequest.result as StoredChunk[]) transaction.objectStore('chunks').delete(chunk.key)
    }
    const batchesRequest = transaction.objectStore('eventBatches').index('sessionId').getAll(sessionId)
    batchesRequest.onsuccess = () => {
      for (const batch of batchesRequest.result as RecordingEventBatch[]) transaction.objectStore('eventBatches').delete(batch.key)
    }
    await saved
  }

  close(): void {
    this.databasePromise?.then((database) => database.close()).catch(() => undefined)
    this.databasePromise = null
  }

  private read<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('Could not read local recording data'))
    })
  }

  private write(database: IDBDatabase, storeName: string, action: (store: IDBObjectStore) => IDBRequest): Promise<void> {
    const transaction = database.transaction(storeName, 'readwrite')
    action(transaction.objectStore(storeName))
    return this.completed(transaction)
  }

  private completed(transaction: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save local recording data'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Local recording save was interrupted'))
    })
  }
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { listStudyArtifacts } from '../../services/api'
import type { StudyArtifact } from '../../types/contracts'

export function useStudyArtifacts(lectureId: string) {
  const [result, setResult] = useState<{ lectureId: string; artifacts: StudyArtifact[]; loading: boolean; error: string }>({
    lectureId, artifacts: [], loading: true, error: '',
  })
  const request = useRef(0)
  const refresh = useCallback(async () => {
    const id = ++request.current
    setResult((previous) => ({ lectureId, artifacts: previous.lectureId === lectureId ? previous.artifacts : [], loading: true, error: '' }))
    try {
      const artifacts = await listStudyArtifacts(lectureId)
      if (id === request.current) setResult({ lectureId, artifacts, loading: false, error: '' })
    } catch (cause) {
      if (id === request.current) setResult({ lectureId, artifacts: [], loading: false, error: cause instanceof Error ? cause.message : 'Visual explanations could not be loaded.' })
    }
  }, [lectureId])

  useEffect(() => {
    void refresh()
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => { request.current++; window.removeEventListener('focus', onFocus) }
  }, [refresh])

  return { ...(result.lectureId === lectureId ? result : { artifacts: [], loading: true, error: '' }), refresh }
}

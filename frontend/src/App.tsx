import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { CreateLecturePage } from './features/lectures/CreateLecturePage'
import { LectureDashboard } from './features/lectures/LectureDashboard'

const LecturePage = lazy(() => import('./features/lectures/LecturePage').then((module) => ({ default: module.LecturePage })))
const RecordingStudio = lazy(() => import('./features/recording/RecordingStudio').then((module) => ({ default: module.RecordingStudio })))
const StudentLibrary = lazy(() => import('./features/playback/StudentLibrary').then((module) => ({ default: module.StudentLibrary })))
const StudentPlayer = lazy(() => import('./features/playback/StudentPlayer').then((module) => ({ default: module.StudentPlayer })))

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LectureDashboard />} />
      <Route path="/lectures/new" element={<CreateLecturePage />} />
      <Route path="/student" element={<Suspense fallback={<main className="app-shell"><div className="loading-panel" role="status">Opening student library…</div></main>}><StudentLibrary /></Suspense>} />
      <Route path="/student/lectures/:lectureId/recordings/:recordingId" element={<Suspense fallback={<main className="app-shell"><div className="loading-panel" role="status">Opening lecture player…</div></main>}><StudentPlayer /></Suspense>} />
      <Route path="/lectures/:lectureId/studio" element={<Suspense fallback={<main className="app-shell"><div className="loading-panel" role="status">Opening recording studio…</div></main>}><RecordingStudio /></Suspense>} />
      <Route path="/lectures/:lectureId" element={<Suspense fallback={<main className="app-shell"><div className="loading-panel" role="status">Opening lecture…</div></main>}><LecturePage /></Suspense>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

import { lazy, Suspense } from 'react'
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/AppLayout'
import { RequireAuth } from './components/RequireAuth'
import { useAuth } from './hooks/useAuth'
import './App.css'
import './styles/tokens.css'
import './styles/foundation.css'
import './styles/shell.css'
import './styles/landing.css'
import './styles/workbench.css'
import './styles/tools.css'
import './styles/theme-vivid.css'

const AuthScreen = lazy(() =>
  import('./components/AuthScreen').then((module) => ({ default: module.AuthScreen })),
)
const AuthCallbackPage = lazy(() =>
  import('./pages/AuthCallbackPage').then((module) => ({ default: module.AuthCallbackPage })),
)
const AnnotatePage = lazy(() =>
  import('./pages/AnnotatePage').then((module) => ({ default: module.AnnotatePage })),
)
const DatasetsPage = lazy(() =>
  import('./pages/DatasetsPage').then((module) => ({ default: module.DatasetsPage })),
)
const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((module) => ({ default: module.LandingPage })),
)
const MatcherPage = lazy(() =>
  import('./pages/MatcherPage').then((module) => ({ default: module.MatcherPage })),
)
const PipelineWorkspaceLayout = lazy(() =>
  import('./pages/PipelineWorkspaceLayout').then((module) => ({
    default: module.PipelineWorkspaceLayout,
  })),
)
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((module) => ({ default: module.ProfilePage })),
)
const GalleryPage = lazy(() =>
  import('./pages/GalleryPage').then((module) => ({ default: module.GalleryPage })),
)
const ReferencePage = lazy(() =>
  import('./pages/ReferencePage').then((module) => ({ default: module.ReferencePage })),
)
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
)

function RouteFallback() {
  return (
    <div className="route-fallback" role="status" aria-label="Loading page">
      <span className="route-fallback__pulse" aria-hidden />
      <span>Preparing the workspace…</span>
    </div>
  )
}

function App() {
  const { loading } = useAuth()

  if (loading) {
    return (
      <div className="app app--boot">
        <div className="app__aurora" aria-hidden />
        <p className="app--boot-msg">Loading…</p>
      </div>
    )
  }

  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<LandingPage />} />
          <Route
            element={
              <RequireAuth>
                <PipelineWorkspaceLayout />
              </RequireAuth>
            }
          >
            <Route path="studio" element={<Outlet />} />
            <Route path="lab" element={<Outlet />} />
          </Route>
          <Route
            path="match"
            element={
              <RequireAuth>
                <MatcherPage />
              </RequireAuth>
            }
          />
          <Route
            path="datasets"
            element={
              <RequireAuth>
                <DatasetsPage />
              </RequireAuth>
            }
          />
          <Route
            path="annotate"
            element={
              <RequireAuth>
                <AnnotatePage />
              </RequireAuth>
            }
          />
          <Route
            path="gallery"
            element={
              <RequireAuth>
                <GalleryPage />
              </RequireAuth>
            }
          />
          <Route path="reference" element={<ReferencePage />} />
          <Route
            path="profile"
            element={
              <RequireAuth>
                <ProfilePage />
              </RequireAuth>
            }
          />
          <Route path="signin" element={<AuthScreen />} />
            <Route path="auth/callback" element={<AuthCallbackPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App

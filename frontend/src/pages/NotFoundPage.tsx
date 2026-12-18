import { ArrowLeft, Workflow } from 'lucide-react'
import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <main className="not-found">
      <div className="not-found__code" aria-hidden>
        404
      </div>
      <div className="not-found__copy">
        <h1>That frame is outside the sequence.</h1>
        <p>
          The route does not exist or the workspace moved. Return home or open Studio to continue
          the experiment.
        </p>
        <div className="not-found__actions">
          <Link className="btn btn--secondary" to="/">
            <ArrowLeft size={17} aria-hidden />
            Return home
          </Link>
          <Link className="btn btn--primary" to="/studio">
            <Workflow size={17} aria-hidden />
            Open Studio
          </Link>
        </div>
      </div>
    </main>
  )
}

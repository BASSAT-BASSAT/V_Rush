import '../styles/loadWorkspace'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getSupabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { MotionToast } from '../motion'
import {
  createAgentToken,
  listAgentTokens,
  revokeAgentToken,
  type AgentScope,
  type AgentTokenMetadata,
} from '../api/agents'

type ProfileRow = {
  id: string
  email: string | null
  display_name: string | null
  phone: string | null
  bio: string | null
  code_export_count: number | null
  studio_image_upload_count: number | null
  created_at: string | null
}

function getInitials(name: string | null | undefined, email: string | null | undefined) {
  const source = (name ?? '').trim() || (email ?? '').trim()
  if (!source) return 'V'
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  const letters = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '')
  return letters.join('') || source[0]?.toUpperCase() || 'V'
}

function formatJoined(iso: string | null | undefined) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

export function ProfilePage() {
  const { bypass, session, accessToken } = useAuth()
  const [row, setRow] = useState<ProfileRow | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [phone, setPhone] = useState('')
  const [bio, setBio] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [agentTokens, setAgentTokens] = useState<AgentTokenMetadata[]>([])
  const [agentTokenName, setAgentTokenName] = useState('My agent')
  const [agentScopes, setAgentScopes] = useState<AgentScope[]>([
    'tools:read',
    'vision:run',
  ])
  const [createdAgentToken, setCreatedAgentToken] = useState<string | null>(null)
  const [agentBusy, setAgentBusy] = useState(false)

  useEffect(() => {
    if (bypass || !session?.user?.id) return

    const sb = getSupabase()
    void sb
      .from('profiles')
      .select('id, email, display_name, phone, bio, code_export_count, studio_image_upload_count, created_at')
      .eq('id', session.user.id)
      .single()
      .then(({ data, error: e }) => {
        if (e) {
          setError(e.message)
          setLoading(false)
          return
        }
        const p = data as ProfileRow
        setRow(p)
        setDisplayName(p.display_name ?? '')
        setPhone(p.phone ?? '')
        setBio(p.bio ?? '')
        setLoading(false)
      })
  }, [bypass, session])

  const refreshAgentTokens = useCallback(async () => {
    if (!accessToken) return
    try {
      setAgentTokens(await listAgentTokens(accessToken))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load agent tokens')
    }
  }, [accessToken])

  useEffect(() => {
    void refreshAgentTokens()
  }, [refreshAgentTokens])

  const createPersonalAgentToken = useCallback(async () => {
    if (!accessToken) return
    setAgentBusy(true)
    setError(null)
    try {
      const result = await createAgentToken(accessToken, {
        name: agentTokenName.trim() || 'My agent',
        scopes: agentScopes,
        expires_in_days: 90,
      })
      setCreatedAgentToken(result.token)
      await refreshAgentTokens()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create agent token')
    } finally {
      setAgentBusy(false)
    }
  }, [accessToken, agentTokenName, agentScopes, refreshAgentTokens])

  const save = useCallback(async () => {
    if (!session?.user?.id) return
    setSaving(true)
    setMessage(null)
    setError(null)
    const sb = getSupabase()
    const { error: e } = await sb
      .from('profiles')
      .update({
        display_name: displayName.trim() || null,
        phone: phone.trim() || null,
        bio: bio.trim() || null,
      })
      .eq('id', session.user.id)
    setSaving(false)
    if (e) {
      setError(e.message)
      return
    }
    setMessage('Profile saved.')
  }, [session, displayName, phone, bio])

  const initials = useMemo(
    () => getInitials(displayName || row?.display_name, row?.email),
    [displayName, row],
  )
  const joined = useMemo(() => formatJoined(row?.created_at), [row])
  const exportCount = row?.code_export_count ?? 0
  const uploadCount = row?.studio_image_upload_count ?? 0
  const bioCount = bio.length

  if (bypass) {
    return (
      <div className="profile-page">
        <header className="profile-page__intro">
          <span className="profile-page__eyebrow">Account</span>
          <h1 className="profile-page__name">Profile</h1>
        </header>
        <section className="workspace-notice" aria-labelledby="profile-offline-title">
          <h2 id="profile-offline-title">Accounts are off in this workspace</h2>
          <p>
            Profile details, usage counts and hosted agent tokens are stored with Supabase sign-in,
            which is disabled here. Everything else runs locally without an account.
          </p>
          <p>
            To connect an MCP client to this machine, run the local stdio server from the backend
            folder: <code>python -m app.mcp.stdio</code>
          </p>
          <div className="workspace-notice__actions">
            <Link to="/studio" className="btn btn--primary">Open Studio</Link>
          </div>
        </section>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="profile-page">
        <p className="panel-hint">Loading profile…</p>
      </div>
    )
  }

  return (
    <div className="profile-page">
      <section className="profile-page__hero" aria-labelledby="profile-hero-title">
        <div className="profile-page__hero-glow" aria-hidden />
        <div className="profile-page__hero-inner">
          <div className="profile-page__avatar" aria-hidden>
            <span>{initials}</span>
          </div>
          <div className="profile-page__identity">
            <span className="profile-page__eyebrow">Your profile</span>
            <h1 id="profile-hero-title" className="profile-page__name">
              {displayName || row?.display_name || row?.email?.split('@')[0] || 'V-Rush user'}
            </h1>
            <p className="profile-page__email">{row?.email}</p>
            {joined && <p className="profile-page__joined">Member since {joined}</p>}
          </div>
        </div>

        <div className="profile-page__stats" role="list">
          <div className="profile-page__stat" role="listitem">
            <span className="profile-page__stat-value">{uploadCount}</span>
            <span className="profile-page__stat-label">Images loaded</span>
          </div>
          <div className="profile-page__stat" role="listitem">
            <span className="profile-page__stat-value">{exportCount}</span>
            <span className="profile-page__stat-label">Pipeline exports</span>
          </div>
          <div className="profile-page__stat" role="listitem">
            <span className="profile-page__stat-value">{bioCount}</span>
            <span className="profile-page__stat-label">Bio characters</span>
          </div>
          <div className="profile-page__stat" role="listitem">
            <span className="profile-page__stat-value">{row?.phone ? '✓' : '—'}</span>
            <span className="profile-page__stat-label">Phone on file</span>
          </div>
        </div>
      </section>

      <MotionToast show={Boolean(error)} kind="error" className="profile-page__banner">
        {error}
      </MotionToast>
      <MotionToast show={Boolean(message)} kind="ok" className="profile-page__banner">
        {message}
      </MotionToast>

      <section className="profile-page__card" aria-labelledby="profile-account-title">
        <header className="profile-page__card-head">
          <h2 id="profile-account-title" className="profile-page__card-title">
            Account
          </h2>
          <p className="profile-page__card-hint">
            Read-only signals pulled from your session.
          </p>
        </header>

        <div className="profile-page__grid">
          <label className="profile-page__field">
            <span className="profile-page__label">Email</span>
            <input
              type="text"
              className="profile-page__input"
              value={row?.email ?? ''}
              readOnly
              disabled
            />
          </label>

          <label className="profile-page__field">
            <span className="profile-page__label">Images loaded in Studio</span>
            <input
              type="text"
              className="profile-page__input"
              value={String(uploadCount)}
              readOnly
              disabled
              title="Times you chose a new image (drop, tray, or open from Datasets)"
            />
          </label>

          <label className="profile-page__field">
            <span className="profile-page__label">Pipeline exports</span>
            <input
              type="text"
              className="profile-page__input"
              value={String(exportCount)}
              readOnly
              disabled
              title="Copy JSON, Copy Python, or Download .py from Export pipeline"
            />
          </label>
        </div>
      </section>

      <section className="profile-page__card" aria-labelledby="profile-public-title">
        <header className="profile-page__card-head">
          <h2 id="profile-public-title" className="profile-page__card-title">
            Public details
          </h2>
          <p className="profile-page__card-hint">
            How you appear when we show authors on shared pipelines.
          </p>
        </header>

        <div className="profile-page__grid">
          <label className="profile-page__field">
            <span className="profile-page__label">Display name</span>
            <input
              type="text"
              className="profile-page__input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              autoComplete="name"
              maxLength={120}
              placeholder="e.g. Mohamed B."
            />
          </label>

          <label className="profile-page__field">
            <span className="profile-page__label">Phone</span>
            <input
              type="tel"
              className="profile-page__input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              maxLength={32}
              placeholder="Optional"
            />
          </label>
        </div>

        <label className="profile-page__field profile-page__field--full">
          <span className="profile-page__label">
            Bio
            <span className="profile-page__counter">{bioCount} / 2000</span>
          </span>
          <textarea
            className="profile-page__textarea"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={5}
            maxLength={2000}
            placeholder="A line or two about what you build with V-Rush."
          />
        </label>

        <div className="profile-page__actions">
          <button
            type="button"
            className="btn btn--primary btn--lg"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </section>

      <section className="profile-page__card" aria-labelledby="profile-agents-title">
        <header className="profile-page__card-head">
          <h2 id="profile-agents-title" className="profile-page__card-title">
            Agent access
          </h2>
          <p className="profile-page__card-hint">
            Create a scoped token for Cursor, Claude, or another MCP client. The raw token is shown once.
          </p>
        </header>

        <div className="profile-page__grid">
          <label className="profile-page__field">
            <span className="profile-page__label">Token name</span>
            <input
              className="profile-page__input"
              value={agentTokenName}
              maxLength={80}
              onChange={(event) => setAgentTokenName(event.target.value)}
            />
          </label>
          <fieldset className="profile-page__field profile-page__agent-scopes">
            <legend className="profile-page__label">Scopes</legend>
            {([
              ['tools:read', 'Discover tools'],
              ['vision:run', 'Run vision'],
              ['annotations:write', 'Write annotations'],
              ['exports:read', 'Read exports'],
            ] as Array<[AgentScope, string]>).map(([scope, label]) => (
              <label key={scope}>
                <input
                  type="checkbox"
                  checked={agentScopes.includes(scope)}
                  onChange={(event) =>
                    setAgentScopes((current) =>
                      event.target.checked
                        ? [...new Set([...current, scope])]
                        : current.filter((value) => value !== scope),
                    )
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          disabled={agentBusy || agentScopes.length === 0}
          onClick={() => void createPersonalAgentToken()}
        >
          {agentBusy ? 'Creating…' : 'Create 90-day token'}
        </button>

        {createdAgentToken && (
          <div className="profile-page__token-reveal" role="status">
            <strong>Copy this token now. It cannot be shown again.</strong>
            <code>{createdAgentToken}</code>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => void navigator.clipboard.writeText(createdAgentToken)}
            >
              Copy token
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setCreatedAgentToken(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="profile-page__token-list">
          {agentTokens.map((token) => (
            <article key={token.id}>
              <div>
                <strong>{token.name}</strong>
                <code>vrush_pat_{token.prefix}_…</code>
                <span>{token.scopes.join(' · ')}</span>
              </div>
              <span>{token.revoked_at ? 'Revoked' : token.last_used_at ? 'Used' : 'Never used'}</span>
              {!token.revoked_at && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    if (!accessToken) return
                    void revokeAgentToken(accessToken, token.id)
                      .then(refreshAgentTokens)
                      .catch((reason: unknown) =>
                        setError(reason instanceof Error ? reason.message : 'Could not revoke token'),
                      )
                  }}
                >
                  Revoke
                </button>
              )}
            </article>
          ))}
          {agentTokens.length === 0 && <p className="panel-hint">No agent tokens yet.</p>}
        </div>

        <details className="profile-page__mcp-setup">
          <summary>MCP client setup</summary>
          <p>Hosted Streamable HTTP endpoint</p>
          <code>{`${(import.meta.env.VITE_API_BASE_URL as string | undefined) || window.location.origin}/api/mcp`}</code>
          <p>Send the token as <code>Authorization: Bearer vrush_pat_…</code>.</p>
          <p>Local stdio command: <code>python -m app.mcp.stdio</code></p>
        </details>
      </section>
    </div>
  )
}

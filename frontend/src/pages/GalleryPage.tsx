import '../styles/loadWorkspace'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { GitFork, LibraryBig, Play, Search, Star, Trash2, Upload } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useI18n } from '../i18n/context'
import {
  deletePublicRecipe,
  galleryConfigured,
  listMyStars,
  listPublicRecipes,
  normalizeTags,
  publishRecipe,
  toggleStar,
  type GallerySort,
  type PublicRecipe,
} from '../lib/gallery'
import { listRecipes, saveRecipe } from '../lib/recipeStorage'
import { encodeRecipeParam, SHARE_PARAM } from '../lib/shareLink'
import { isMlOp } from '../cv/mlOps'

export function GalleryPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { session, bypass } = useAuth()
  const [items, setItems] = useState<PublicRecipe[]>([])
  const [stars, setStars] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<GallerySort>('stars')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)
  const local = useMemo(() => listRecipes(), [publishOpen]) // eslint-disable-line react-hooks/exhaustive-deps -- refresh when the form opens
  const [pubId, setPubId] = useState('')
  const [pubDesc, setPubDesc] = useState('')
  const [pubTags, setPubTags] = useState('')
  const [pubAuthor, setPubAuthor] = useState(() => session?.user.email?.split('@')[0] ?? '')
  const [publishing, setPublishing] = useState(false)

  const available = !bypass && galleryConfigured()
  const userId = session?.user.id ?? null

  const refresh = useCallback(async () => {
    if (!available) return
    setLoading(true)
    setError(null)
    try {
      const [rows, mine] = await Promise.all([listPublicRecipes({ query, sort }), listMyStars()])
      setItems(rows)
      setStars(mine)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the gallery.')
    } finally {
      setLoading(false)
    }
  }, [available, query, sort])

  useEffect(() => {
    const id = window.setTimeout(() => void refresh(), query ? 300 : 0)
    return () => window.clearTimeout(id)
  }, [refresh, query])

  const open = (recipe: PublicRecipe) => {
    const token = encodeRecipeParam({ name: recipe.name, steps: recipe.steps })
    navigate(`${recipe.mode === 'ml' ? '/lab' : '/studio'}?${SHARE_PARAM}=${token}`)
  }

  const fork = (recipe: PublicRecipe) => {
    try {
      saveRecipe(
        `${recipe.name} (fork)`,
        recipe.steps.map((s) => ({ key: crypto.randomUUID(), op: s.op, paramsJson: JSON.stringify(s.params) })),
      )
      setNotice(t('Forked into your local recipe library.'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fork failed.')
    }
  }

  const star = async (recipe: PublicRecipe) => {
    try {
      const res = await toggleStar(recipe.id)
      setItems((prev) => prev.map((r) => (r.id === recipe.id ? { ...r, star_count: res.star_count } : r)))
      setStars((prev) => {
        const next = new Set(prev)
        if (res.starred) next.add(recipe.id)
        else next.delete(recipe.id)
        return next
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Star failed.')
    }
  }

  const remove = async (recipe: PublicRecipe) => {
    if (!window.confirm(t('Delete “{name}” from the public gallery?', { name: recipe.name }))) return
    try {
      await deletePublicRecipe(recipe.id)
      setItems((prev) => prev.filter((r) => r.id !== recipe.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed.')
    }
  }

  const publish = async () => {
    const recipe = local.find((r) => r.id === pubId)
    if (!recipe) return
    setPublishing(true)
    setError(null)
    try {
      await publishRecipe({
        name: recipe.name,
        description: pubDesc,
        steps: recipe.steps,
        tags: normalizeTags(pubTags),
        mode: recipe.steps.some((s) => isMlOp(s.op)) ? 'ml' : 'classical',
        authorName: pubAuthor,
      })
      setPublishOpen(false)
      setPubId('')
      setPubDesc('')
      setPubTags('')
      setNotice(t('Published. Everyone signed in can now find it here.'))
      void refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Publish failed.')
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div className="gallery-page">
      <header className="page-head">
        <h1>
          <LibraryBig size={22} aria-hidden /> {t('Recipe gallery')}
        </h1>
        <p>{t('Pipelines published by the community. Open one in Studio, fork it into your library, or star the ones you use.')}</p>
      </header>

      {!available ? (
        <p className="panel-hint">{t('The gallery needs Supabase (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) and a signed-in account.')}</p>
      ) : (
        <>
          <div className="gallery-page__controls">
            <label className="gallery-page__search">
              <Search size={16} aria-hidden />
              <span className="visually-hidden">{t('Search recipes')}</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search by name, description, or tag')} />
            </label>
            <label>
              <span className="visually-hidden">{t('Sort')}</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as GallerySort)}>
                <option value="stars">{t('Most starred')}</option>
                <option value="new">{t('Newest')}</option>
              </select>
            </label>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => setPublishOpen((v) => !v)} aria-expanded={publishOpen}>
              <Upload size={14} aria-hidden /> {t('Publish a recipe')}
            </button>
          </div>

          {publishOpen && (
            <section className="tool-panel tool-panel--static" aria-label={t('Publish a recipe')}>
              <div className="tool-panel__body">
                {local.length === 0 ? (
                  <p className="panel-hint">{t('Save a recipe in Studio first (Pipeline → Recipe library), then publish it here.')}</p>
                ) : (
                  <div className="form-grid form-grid--wide">
                    <label>
                      <span>{t('Recipe')}</span>
                      <select value={pubId} onChange={(e) => setPubId(e.target.value)}>
                        <option value="">{t('Choose a saved recipe…')}</option>
                        {local.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} · {r.steps.length} {t('steps')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>{t('Shown as')}</span>
                      <input value={pubAuthor} maxLength={60} onChange={(e) => setPubAuthor(e.target.value)} />
                    </label>
                    <label className="form-grid__full">
                      <span>{t('Description')}</span>
                      <textarea rows={2} maxLength={500} value={pubDesc} onChange={(e) => setPubDesc(e.target.value)} />
                    </label>
                    <label className="form-grid__full">
                      <span>{t('Tags (comma separated)')}</span>
                      <input value={pubTags} onChange={(e) => setPubTags(e.target.value)} placeholder="edges, denoise" />
                    </label>
                    <div className="toolbar form-grid__full">
                      <button type="button" className="btn btn--primary btn--sm" disabled={!pubId || publishing} onClick={() => void publish()}>
                        {publishing ? t('Publishing…') : t('Publish')}
                      </button>
                      <span className="panel-hint">{t('Published recipes are visible to every signed-in user.')}</span>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {notice && <p className="panel-hint panel-hint--ok" role="status">{notice}</p>}
          {error && <p className="panel-hint panel-hint--error" role="alert">{error}</p>}
          {loading && items.length === 0 && <p className="panel-hint" role="status">{t('Loading…')}</p>}
          {!loading && !error && items.length === 0 && <p className="panel-hint">{t('No recipes yet. Be the first to publish one.')}</p>}

          <ul className="gallery-grid">
            {items.map((recipe) => (
              <li key={recipe.id} className="gallery-card">
                <div className="gallery-card__head">
                  <h2>{recipe.name}</h2>
                  <span className="chip">{recipe.mode === 'ml' ? t('Deep Lab') : t('Classical')}</span>
                </div>
                <p className="gallery-card__by">
                  {t('by {name}', { name: recipe.author_name })} · {new Date(recipe.created_at).toLocaleDateString()}
                </p>
                {recipe.description && <p className="gallery-card__desc">{recipe.description}</p>}
                <ol className="gallery-card__steps">
                  {recipe.steps.slice(0, 6).map((s, i) => (
                    <li key={i}><code>{s.op}</code></li>
                  ))}
                  {recipe.steps.length > 6 && <li>+{recipe.steps.length - 6}</li>}
                </ol>
                {recipe.tags.length > 0 && (
                  <p className="gallery-card__tags">
                    {recipe.tags.map((tag) => (
                      <button key={tag} type="button" className="tag" onClick={() => setQuery(tag)}>#{tag}</button>
                    ))}
                  </p>
                )}
                <div className="gallery-card__actions">
                  <button type="button" className="btn btn--sm" onClick={() => open(recipe)}>
                    <Play size={14} aria-hidden /> {t('Open in Studio')}
                  </button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => fork(recipe)}>
                    <GitFork size={14} aria-hidden /> {t('Fork')}
                  </button>
                  <button
                    type="button"
                    className={`btn btn--ghost btn--sm${stars.has(recipe.id) ? ' btn--starred' : ''}`}
                    aria-pressed={stars.has(recipe.id)}
                    onClick={() => void star(recipe)}
                  >
                    <Star size={14} aria-hidden /> {recipe.star_count}
                    <span className="visually-hidden">{stars.has(recipe.id) ? t('Unstar') : t('Star')}</span>
                  </button>
                  {userId === recipe.owner_id && (
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => void remove(recipe)}>
                      <Trash2 size={14} aria-hidden />
                      <span className="visually-hidden">{t('Delete')}</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

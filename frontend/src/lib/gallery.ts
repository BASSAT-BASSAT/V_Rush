import { getSupabase } from './supabase'
import { parseRecipe, RECIPE_SCHEMA, type RecipeStep } from './recipeStorage'

export interface PublicRecipe {
  id: string
  owner_id: string
  author_name: string
  name: string
  description: string
  steps: RecipeStep[]
  tags: string[]
  mode: 'classical' | 'ml'
  star_count: number
  fork_of: string | null
  created_at: string
}

export type GallerySort = 'stars' | 'new'

const COLUMNS = 'id, owner_id, author_name, name, description, steps, tags, mode, star_count, fork_of, created_at'

export function galleryConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL?.trim() && import.meta.env.VITE_SUPABASE_ANON_KEY?.trim())
}

function friendly(error: { message?: string; code?: string } | null, fallback: string): Error {
  if (error?.code === '42P01' || /public_recipes/.test(error?.message ?? '')) {
    return new Error('The gallery tables are not set up yet. Apply the Supabase migration 20261218120000_public_recipe_gallery.sql.')
  }
  return new Error(error?.message || fallback)
}

/** Normalize free-text tags: lowercase, short, unique, at most 8. */
export function normalizeTags(raw: string): string[] {
  const tags = raw
    .split(/[,#\s]+/)
    .map((tag) => tag.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24))
    .filter(Boolean)
  return [...new Set(tags)].slice(0, 8)
}

export async function listPublicRecipes(options: { query?: string; sort?: GallerySort; limit?: number } = {}): Promise<PublicRecipe[]> {
  let q = getSupabase().from('public_recipes').select(COLUMNS)
  const text = options.query?.trim()
  if (text) {
    // PostgREST "or" filter: escape the characters it treats as syntax.
    const safe = text.replace(/[%,()*\\]/g, ' ').slice(0, 60)
    const tag = normalizeTags(text)[0]
    q = q.or(`name.ilike.%${safe}%,description.ilike.%${safe}%${tag ? `,tags.cs.{${tag}}` : ''}`)
  }
  q = options.sort === 'new'
    ? q.order('created_at', { ascending: false })
    : q.order('star_count', { ascending: false }).order('created_at', { ascending: false })
  const { data, error } = await q.limit(options.limit ?? 60)
  if (error) throw friendly(error, 'Could not load the gallery.')
  return (data ?? []) as PublicRecipe[]
}

export async function listMyStars(): Promise<Set<string>> {
  const { data, error } = await getSupabase().from('recipe_stars').select('recipe_id')
  if (error) return new Set()
  return new Set((data ?? []).map((row: { recipe_id: string }) => row.recipe_id))
}

export async function publishRecipe(input: {
  name: string
  description: string
  steps: RecipeStep[]
  tags: string[]
  mode: 'classical' | 'ml'
  authorName: string
  forkOf?: string | null
}): Promise<PublicRecipe> {
  // Same validation as local recipes, so nothing unloadable is published.
  const recipe = parseRecipe({ schema: RECIPE_SCHEMA, name: input.name, steps: input.steps })
  const { data, error } = await getSupabase()
    .from('public_recipes')
    .insert({
      name: recipe.name,
      description: input.description.trim().slice(0, 500),
      steps: recipe.steps,
      tags: input.tags.slice(0, 8),
      mode: input.mode,
      author_name: input.authorName.trim().slice(0, 60) || 'Anonymous',
      fork_of: input.forkOf ?? null,
    })
    .select(COLUMNS)
    .single()
  if (error) throw friendly(error, 'Could not publish the recipe.')
  return data as PublicRecipe
}

export async function deletePublicRecipe(id: string): Promise<void> {
  const { error } = await getSupabase().from('public_recipes').delete().eq('id', id)
  if (error) throw friendly(error, 'Could not delete the recipe.')
}

export async function toggleStar(id: string): Promise<{ starred: boolean; star_count: number }> {
  const { data, error } = await getSupabase().rpc('toggle_recipe_star', { p_recipe_id: id })
  if (error) throw friendly(error, 'Could not update the star.')
  return data as { starred: boolean; star_count: number }
}

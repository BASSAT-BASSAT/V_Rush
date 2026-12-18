import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import { parseRecipe, RECIPE_SCHEMA, type RecipeStep } from './recipeStorage'

/** Query parameter that carries a compressed recipe: ``/studio?r=…``. */
export const SHARE_PARAM = 'r'
/** Keep links pasteable into chat apps and issue trackers. */
export const MAX_SHARE_PARAM_LENGTH = 6000

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  const bin = atob(padded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export interface SharedRecipe {
  name: string
  steps: RecipeStep[]
}

/** Compress a recipe into a URL-safe token (version-prefixed so the format can evolve). */
export function encodeRecipeParam(recipe: SharedRecipe): string {
  const json = JSON.stringify({ v: 1, n: recipe.name, s: recipe.steps.map((step) => [step.op, step.params]) })
  const token = `1${toBase64Url(deflateSync(strToU8(json), { level: 9 }))}`
  if (token.length > MAX_SHARE_PARAM_LENGTH) {
    throw new Error('This pipeline is too large for a link. Export the recipe file instead.')
  }
  return token
}

/** Decode and validate a token from ``encodeRecipeParam``. Throws a readable error when invalid. */
export function decodeRecipeParam(token: string, knownOps?: Set<string>): SharedRecipe {
  if (!token || token.length > MAX_SHARE_PARAM_LENGTH || token[0] !== '1') {
    throw new Error('This share link is not a V-Rush recipe link.')
  }
  let raw: unknown
  try {
    raw = JSON.parse(strFromU8(inflateSync(fromBase64Url(token.slice(1)))))
  } catch {
    throw new Error('This share link is damaged or incomplete.')
  }
  const doc = raw as { v?: unknown; n?: unknown; s?: unknown }
  if (doc.v !== 1 || !Array.isArray(doc.s)) throw new Error('Unsupported share link version.')
  const steps = doc.s.map((entry) => {
    const [op, params] = Array.isArray(entry) ? entry : []
    return { op, params }
  })
  const recipe = parseRecipe(
    { schema: RECIPE_SCHEMA, name: typeof doc.n === 'string' && doc.n.trim() ? doc.n : 'Shared pipeline', steps },
    knownOps,
  )
  return { name: recipe.name, steps: recipe.steps }
}

/** Absolute Studio/Lab URL that opens this recipe. */
export function buildShareUrl(recipe: SharedRecipe, origin: string, path = '/studio'): string {
  const url = new URL(path, origin)
  url.searchParams.set(SHARE_PARAM, encodeRecipeParam(recipe))
  return url.toString()
}

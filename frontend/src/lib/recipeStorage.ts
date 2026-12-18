import type { PipelineStepUI } from '../types/cv'

export const RECIPE_SCHEMA = 'vrush-recipe-v1' as const

export interface RecipeStep {
  op: string
  params: Record<string, unknown>
}

export interface PipelineRecipe {
  schema: typeof RECIPE_SCHEMA
  id: string
  name: string
  createdAt: string
  updatedAt: string
  steps: RecipeStep[]
}

const RECIPES_KEY = 'vrush-recipes-v1'
const SESSION_KEY = 'vrush-last-pipeline-v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseRecipe(value: unknown, knownOps?: Set<string>): PipelineRecipe {
  if (!isRecord(value) || value.schema !== RECIPE_SCHEMA) {
    throw new Error(`Recipe must use schema "${RECIPE_SCHEMA}".`)
  }
  if (typeof value.name !== 'string' || !value.name.trim()) {
    throw new Error('Recipe name is required.')
  }
  if (!Array.isArray(value.steps) || value.steps.length > 100) {
    throw new Error('Recipe steps must be an array with at most 100 operations.')
  }
  const steps = value.steps.map((raw, index) => {
    if (!isRecord(raw) || typeof raw.op !== 'string' || !raw.op.trim()) {
      throw new Error(`Step ${index + 1} is missing a valid operation id.`)
    }
    if (knownOps && !knownOps.has(raw.op)) {
      throw new Error(`Step ${index + 1} uses unavailable operation "${raw.op}".`)
    }
    if (!isRecord(raw.params)) {
      throw new Error(`Step ${index + 1} parameters must be a JSON object.`)
    }
    return { op: raw.op, params: raw.params }
  })
  const now = new Date().toISOString()
  return {
    schema: RECIPE_SCHEMA,
    id: typeof value.id === 'string' && value.id ? value.id : crypto.randomUUID(),
    name: value.name.trim().slice(0, 80),
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : now,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : now,
    steps,
  }
}

export function stepsToRecipeSteps(steps: PipelineStepUI[]): RecipeStep[] {
  return steps.map((step, index) => {
    let params: unknown
    try {
      params = JSON.parse(step.paramsJson || '{}')
    } catch {
      throw new Error(`Step ${index + 1} (${step.op}) has invalid parameter JSON.`)
    }
    if (!isRecord(params)) {
      throw new Error(`Step ${index + 1} (${step.op}) parameters must be a JSON object.`)
    }
    return { op: step.op, params }
  })
}

export function recipeToUiSteps(recipe: PipelineRecipe): PipelineStepUI[] {
  return recipe.steps.map((step) => ({
    key: crypto.randomUUID(),
    op: step.op,
    paramsJson: JSON.stringify(step.params, null, 2),
  }))
}

export function listRecipes(): PipelineRecipe[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(RECIPES_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .map((item) => {
        try {
          return parseRecipe(item)
        } catch {
          return null
        }
      })
      .filter((item): item is PipelineRecipe => item !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  } catch {
    return []
  }
}

function writeRecipes(recipes: PipelineRecipe[]) {
  window.localStorage.setItem(RECIPES_KEY, JSON.stringify(recipes))
}

export function saveRecipe(name: string, steps: PipelineStepUI[], existingId?: string): PipelineRecipe {
  const all = listRecipes()
  const previous = existingId ? all.find((item) => item.id === existingId) : undefined
  const now = new Date().toISOString()
  const recipe: PipelineRecipe = {
    schema: RECIPE_SCHEMA,
    id: previous?.id ?? crypto.randomUUID(),
    name: name.trim().slice(0, 80) || 'Untitled recipe',
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    steps: stepsToRecipeSteps(steps),
  }
  writeRecipes([recipe, ...all.filter((item) => item.id !== recipe.id)])
  return recipe
}

export function deleteRecipe(id: string) {
  writeRecipes(listRecipes().filter((item) => item.id !== id))
}

export function duplicateRecipe(id: string): PipelineRecipe | null {
  const source = listRecipes().find((item) => item.id === id)
  if (!source) return null
  const now = new Date().toISOString()
  const copy = { ...source, id: crypto.randomUUID(), name: `${source.name} copy`, createdAt: now, updatedAt: now }
  writeRecipes([copy, ...listRecipes()])
  return copy
}

export function rememberLastSession(steps: PipelineStepUI[]) {
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(stepsToRecipeSteps(steps)))
}

export function restoreLastSession(knownOps?: Set<string>): PipelineStepUI[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SESSION_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    const recipe = parseRecipe({
      schema: RECIPE_SCHEMA,
      name: 'Last session',
      steps: raw,
    }, knownOps)
    return recipeToUiSteps(recipe)
  } catch {
    return []
  }
}

export function downloadRecipe(recipe: PipelineRecipe) {
  const blob = new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${recipe.name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'recipe'}.vrush.json`
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

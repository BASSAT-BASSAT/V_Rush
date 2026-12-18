import { describe, expect, it } from 'vitest'
import {
  parseRecipe,
  recipeToUiSteps,
  RECIPE_SCHEMA,
  stepsToRecipeSteps,
} from './recipeStorage'

describe('recipe storage contracts', () => {
  it('round-trips UI steps without losing parameters', () => {
    const source = [
      { key: 'one', op: 'gaussian_blur', paramsJson: '{"kernel": 5}' },
      { key: 'two', op: 'canny', paramsJson: '{"low": 40, "high": 120}' },
    ]
    const parsed = parseRecipe({
      schema: RECIPE_SCHEMA,
      name: 'Edge inspection',
      steps: stepsToRecipeSteps(source),
    }, new Set(['gaussian_blur', 'canny']))

    expect(parsed.steps).toEqual([
      { op: 'gaussian_blur', params: { kernel: 5 } },
      { op: 'canny', params: { low: 40, high: 120 } },
    ])
    expect(recipeToUiSteps(parsed).map(({ op, paramsJson }) => [op, JSON.parse(paramsJson)])).toEqual([
      ['gaussian_blur', { kernel: 5 }],
      ['canny', { low: 40, high: 120 }],
    ])
  })

  it('rejects unknown operations before importing a recipe', () => {
    expect(() => parseRecipe({
      schema: RECIPE_SCHEMA,
      name: 'Unsafe import',
      steps: [{ op: 'not_registered', params: {} }],
    }, new Set(['canny']))).toThrow('unavailable operation')
  })

  it('rejects non-object parameter payloads', () => {
    expect(() => parseRecipe({
      schema: RECIPE_SCHEMA,
      name: 'Invalid params',
      steps: [{ op: 'canny', params: ['wrong'] }],
    })).toThrow('parameters must be a JSON object')
  })
})

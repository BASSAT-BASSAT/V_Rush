import { useMemo, useRef, useState } from 'react'
import { Copy, Download, Save, Trash2, Upload } from 'lucide-react'
import {
  deleteRecipe,
  downloadRecipe,
  duplicateRecipe,
  listRecipes,
  parseRecipe,
  recipeToUiSteps,
  saveRecipe,
  type PipelineRecipe,
} from '../lib/recipeStorage'
import type { OpInfo, PipelineStepUI } from '../types/cv'

interface RecipePanelProps {
  steps: PipelineStepUI[]
  ops: OpInfo[]
  disabled?: boolean
  onLoad: (steps: PipelineStepUI[]) => void
  onNotice: (kind: 'ok' | 'error', text: string) => void
}

export function RecipePanel({ steps, ops, disabled, onLoad, onNotice }: RecipePanelProps) {
  const [recipes, setRecipes] = useState<PipelineRecipe[]>(() => listRecipes())
  const [selectedId, setSelectedId] = useState('')
  const [name, setName] = useState('')
  const importRef = useRef<HTMLInputElement | null>(null)
  const knownOps = useMemo(() => new Set(ops.map((op) => op.id)), [ops])
  const selected = recipes.find((recipe) => recipe.id === selectedId) ?? null

  const refresh = (preferredId?: string) => {
    const next = listRecipes()
    setRecipes(next)
    if (preferredId) setSelectedId(preferredId)
  }

  const handleSave = () => {
    try {
      const saved = saveRecipe(name || selected?.name || 'Untitled recipe', steps, selected?.id)
      setName(saved.name)
      refresh(saved.id)
      onNotice('ok', `Saved recipe “${saved.name}”.`)
    } catch (error) {
      onNotice('error', error instanceof Error ? error.message : 'Could not save recipe.')
    }
  }

  const handleLoad = () => {
    if (!selected) return
    try {
      const validated = parseRecipe(selected, knownOps)
      onLoad(recipeToUiSteps(validated))
      setName(validated.name)
      onNotice('ok', `Loaded recipe “${validated.name}”.`)
    } catch (error) {
      onNotice('error', error instanceof Error ? error.message : 'Could not load recipe.')
    }
  }

  const handleImport = async (file: File) => {
    try {
      const parsed = parseRecipe(JSON.parse(await file.text()), knownOps)
      const saved = saveRecipe(parsed.name, recipeToUiSteps(parsed))
      refresh(saved.id)
      setName(saved.name)
      onLoad(recipeToUiSteps(saved))
      onNotice('ok', `Imported and loaded “${saved.name}”.`)
    } catch (error) {
      onNotice('error', error instanceof Error ? error.message : 'Invalid recipe file.')
    }
  }

  return (
    <section className="recipe-panel" aria-labelledby="recipe-panel-title">
      <div className="recipe-panel__head">
        <div>
          <h3 id="recipe-panel-title">Recipe library</h3>
          <p>Versioned locally in this browser. Import files are validated before loading.</p>
        </div>
        <span className="recipe-panel__schema">v1</span>
      </div>

      <label className="recipe-panel__field">
        <span>Recipe name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. low-light edge inspection"
          maxLength={80}
          disabled={disabled}
        />
      </label>

      <div className="recipe-panel__save">
        <button type="button" className="btn btn--primary btn--sm" disabled={disabled || steps.length === 0} onClick={handleSave}>
          <Save size={15} aria-hidden />
          {selected ? 'Update recipe' : 'Save recipe'}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" disabled={disabled} onClick={() => importRef.current?.click()}>
          <Upload size={15} aria-hidden />
          Import
        </button>
        <input
          ref={importRef}
          hidden
          type="file"
          accept=".json,.vrush.json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void handleImport(file)
            event.currentTarget.value = ''
          }}
        />
      </div>

      {recipes.length > 0 ? (
        <>
          <label className="recipe-panel__field">
            <span>Saved recipes</span>
            <select
              value={selectedId}
              onChange={(event) => {
                const id = event.target.value
                setSelectedId(id)
                setName(recipes.find((recipe) => recipe.id === id)?.name ?? '')
              }}
              disabled={disabled}
            >
              <option value="">Choose a recipe…</option>
              {recipes.map((recipe) => (
                <option key={recipe.id} value={recipe.id}>
                  {recipe.name} · {recipe.steps.length} steps
                </option>
              ))}
            </select>
          </label>
          <div className="recipe-panel__actions">
            <button type="button" className="btn btn--sm" disabled={!selected || disabled} onClick={handleLoad}>
              Load
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={!selected || disabled}
              onClick={() => {
                if (!selected) return
                const copy = duplicateRecipe(selected.id)
                if (copy) {
                  refresh(copy.id)
                  setName(copy.name)
                  onNotice('ok', `Duplicated as “${copy.name}”.`)
                }
              }}
            >
              <Copy size={14} aria-hidden /> Duplicate
            </button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={!selected} onClick={() => selected && downloadRecipe(selected)}>
              <Download size={14} aria-hidden /> Export
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={!selected || disabled}
              onClick={() => {
                if (!selected) return
                deleteRecipe(selected.id)
                setSelectedId('')
                setName('')
                refresh()
                onNotice('ok', 'Recipe deleted.')
              }}
            >
              <Trash2 size={14} aria-hidden /> Delete
            </button>
          </div>
        </>
      ) : (
        <p className="recipe-panel__empty">No saved recipes yet. Build a stack, name it, and save it here.</p>
      )}
    </section>
  )
}

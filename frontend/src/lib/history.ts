import { useCallback, useState, type SetStateAction } from 'react'

/** Undo/redo stacks around a present value. Pure, so it is easy to test. */
export interface HistoryState<T> {
  past: T[]
  present: T
  future: T[]
  /** Time and tag of the last commit; equal tags within ``coalesceMs`` merge into one undo step. */
  lastAt: number
  lastTag: string | null
}

export const HISTORY_LIMIT = 50
export const COALESCE_MS = 800

export function initHistory<T>(present: T): HistoryState<T> {
  return { past: [], present, future: [], lastAt: 0, lastTag: null }
}

export function commitHistory<T>(
  state: HistoryState<T>,
  next: T,
  options: { tag?: string | null; now?: number; record?: boolean } = {},
): HistoryState<T> {
  if (Object.is(next, state.present)) return state
  const now = options.now ?? Date.now()
  const tag = options.tag ?? null
  if (options.record === false) {
    return { ...state, present: next }
  }
  // Typing in one parameter box should undo as one step, not one step per key.
  const coalesce = tag !== null && tag === state.lastTag && now - state.lastAt < COALESCE_MS
  return {
    past: coalesce ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    lastAt: now,
    lastTag: tag,
  }
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  const previous = state.past.at(-1)
  if (previous === undefined) return state
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future].slice(0, HISTORY_LIMIT),
    lastAt: 0,
    lastTag: null,
  }
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  const [next, ...rest] = state.future
  if (next === undefined) return state
  return {
    past: [...state.past, state.present].slice(-HISTORY_LIMIT),
    present: next,
    future: rest,
    lastAt: 0,
    lastTag: null,
  }
}

/**
 * ``useState`` with undo/redo. ``set(next, { tag })`` coalesces rapid edits that share a tag
 * (e.g. ``params:<stepKey>``) into one undo step; ``{ record: false }`` updates without history.
 */
export function useUndoableState<T>(initial: T) {
  const [state, setState] = useState(() => initHistory(initial))
  const set = useCallback(
    (action: SetStateAction<T>, options?: { tag?: string | null; record?: boolean }) => {
      setState((prev) => {
        const next = typeof action === 'function' ? (action as (value: T) => T)(prev.present) : action
        return commitHistory(prev, next, options)
      })
    },
    [],
  )
  const undo = useCallback(() => setState(undoHistory), [])
  const redo = useCallback(() => setState(redoHistory), [])

  return {
    value: state.present,
    set,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  }
}

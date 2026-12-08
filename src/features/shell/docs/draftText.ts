// An editor can unmount after navigation has already saved or changed the document.
// Let persistence commit the active draft while its owning document is still current.
let flush: (() => void) | undefined

export function registerNodeTextDraft(commit: () => void): () => void {
  flush = commit
  return () => {
    if (flush === commit) flush = undefined
  }
}

export function flushNodeTextDraft(): void {
  flush?.()
}

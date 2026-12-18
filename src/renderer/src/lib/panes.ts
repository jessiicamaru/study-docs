// Two documents side by side: keys like Ctrl+S, Ctrl+F or the arrow keys go to the pane in use
// (the one last clicked or typed in), not to both.

/** Whether `el` is in the pane in use (always true with a single pane). */
export function inActivePane(el: Element | null | undefined): boolean {
  const pane = el?.closest('.doc-pane')
  return !pane || pane.classList.contains('pane-active') || !document.querySelector('.doc-pane.side')
}

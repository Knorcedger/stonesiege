// Keeps Tab inside a modal overlay, so keyboard focus cannot wander onto
// controls the overlay is covering.

/** Where Tab should land, or null to let the browser move focus itself. */
export function nextTrappedIndex(current: number, count: number, backwards: boolean): number | null {
  if (count === 0) return null;
  if (current < 0) return backwards ? count - 1 : 0;
  if (backwards && current === 0) return count - 1;
  if (!backwards && current === count - 1) return 0;
  return null;
}

export function trapFocus(overlay: HTMLElement): void {
  overlay.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const items = [...overlay.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select, [tabindex]',
    )].filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
    const next = nextTrappedIndex(items.indexOf(document.activeElement as HTMLElement), items.length, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    items[next].focus();
  });
}

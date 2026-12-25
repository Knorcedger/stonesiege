// What kind of pointer the player is mostly using. Touch players cannot hover,
// have no Shift or letter keys, and need bigger targets, so the HUD, the help
// and the menus all ask here instead of guessing from the screen width.

/** Set on <html> while the main pointer is a finger; every touch-only CSS rule keys off it. */
export const COARSE_POINTER_CLASS = 'bf-coarse';

interface PointerWindow {
  matchMedia?: (query: string) => { matches: boolean };
  location?: { search: string };
}

/**
 * True when the main pointer is a finger. In dev builds `?touch=1` forces the
 * touch presentation, so it can be checked in a desktop browser.
 */
export function isCoarsePointer(
  win: PointerWindow | undefined = typeof window === 'undefined' ? undefined : window,
  dev: boolean = !!import.meta.env?.DEV,
): boolean {
  if (!win) return false;
  if (dev && new URLSearchParams(win.location?.search ?? '').get('touch') === '1') return true;
  return win.matchMedia?.('(pointer: coarse)').matches ?? false;
}

/** Mirror the pointer kind onto <html>, and keep it right if a mouse is plugged in. */
export function watchPointerKind(): void {
  const apply = (): void => {
    document.documentElement.classList.toggle(COARSE_POINTER_CLASS, isCoarsePointer());
  };
  apply();
  window.matchMedia?.('(pointer: coarse)').addEventListener?.('change', apply);
}

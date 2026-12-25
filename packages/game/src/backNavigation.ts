// What one press of Back does during a match (Android's button, or the browser's
// through index.ts). It always undoes the topmost thing on screen, and never
// leaves a running match.

export type BackAction =
  | 'closeHelp' | 'endScreen' | 'cancelPlacement' | 'clearArmedVerb' | 'resume' | 'pause';

export function backAction(on: {
  endScreen: boolean; help: boolean; paused: boolean; placing: boolean; armed: boolean;
}): BackAction {
  if (on.endScreen) return 'endScreen';
  if (on.help) return 'closeHelp';
  // The pause menu covers the map, so it goes before anything armed underneath.
  if (on.paused) return 'resume';
  if (on.placing) return 'cancelPlacement';
  if (on.armed) return 'clearArmedVerb';
  return 'pause';
}

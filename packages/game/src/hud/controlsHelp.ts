// "How to control" for the Help and Pause screens and the one-time tips. The
// gestures here are the ones input.ts implements; touch and mouse players each
// see only their own, because hover, Shift and right-click do not exist on a phone.

import type { FirstRunTip } from '../firstRun';

export interface ControlHint {
  action: string;
  how: string;
}

const TOUCH: readonly ControlHint[] = [
  { action: 'Select', how: 'Tap a unit or building. Tap it twice to select every one of its kind on screen.' },
  { action: 'Select a group', how: 'Hold a finger on the map until a ring appears, then drag a box over your units.' },
  { action: 'Give an order', how: 'With units selected, tap the ground to move, an enemy to attack, or a resource to gather.' },
  { action: 'Attack on the way', how: 'With soldiers selected, hold the map until the ring appears, let go, then tap where to march.' },
  { action: 'Deselect', how: 'Tap with two fingers, or tap ✕.' },
  { action: 'Move the view', how: 'Drag one finger across the map, or tap and drag on the minimap. Pinch to zoom.' },
  { action: 'Find idle units', how: 'Tap a badge at the top to jump to the next idle villager or soldier. Hold the soldier badge to select your whole army.' },
  { action: 'Learn a button', how: 'Hold any button to read what it does and costs.' },
  { action: 'Train faster', how: 'Tap ×1 beside the units to switch to ×5, and each tap queues five.' },
];

const MOUSE: readonly ControlHint[] = [
  { action: 'Select', how: 'Left-click a unit or building. Double-click to select every one of its kind on screen.' },
  { action: 'Select a group', how: 'Left-drag a box over your units. Hold Shift to add to your selection.' },
  { action: 'Give an order', how: 'Right-click the ground to move, an enemy to attack, or a resource to gather.' },
  { action: 'Deselect', how: 'Left-click empty ground, or press Esc.' },
  { action: 'Move the view', how: 'WASD, the arrow keys, a middle-button drag, or the edge of the screen. Scroll, + and − zoom.' },
  { action: 'Control groups', how: 'Ctrl+1 to 4 saves the selected units, 1 to 4 selects them. Press the number again to go to them.' },
  { action: 'Jump to', how: 'Period (.) finds the next idle villager. H goes to your Town Center.' },
  { action: 'Commands', how: 'Press the letter on a command button. Shift-click a unit to queue five, or a building site to keep building.' },
  { action: 'Pause', how: 'P pauses. P or Esc resumes.' },
];

export function controlsList(coarse: boolean): readonly ControlHint[] {
  return coarse ? TOUCH : MOUSE;
}

/** The lead line in Help: how to read a command button with this pointer. */
export function tooltipIntro(coarse: boolean): { lead: string; rest: string } {
  return {
    lead: coarse ? 'Hold any command button' : 'Hover or focus any command button',
    rest: ' to read its cost and purpose. Extended tips add exact upgrade effects, unit roles and combat counters.',
  };
}

export function firstRunTipText(tip: FirstRunTip, coarse: boolean): string {
  switch (tip) {
    case 'idleVillager':
      return coarse
        ? 'A villager is idle. Tap the glowing badge at the top to find them, then tap food, wood or gold.'
        : 'A villager is idle. Press the period key or click the glowing badge to find them, then right-click food, wood or gold.';
    case 'boxSelect':
      return coarse
        ? 'You have a squad. Hold a finger on the map until a ring appears, then drag a box over your soldiers.'
        : 'You have a squad. Drag a box over your soldiers to command them together.';
  }
}

export function renderControlsList(coarse: boolean): HTMLElement {
  const list = document.createElement('dl');
  list.className = 'bf-controls';
  for (const { action, how } of controlsList(coarse)) {
    const dt = document.createElement('dt');
    dt.textContent = action;
    const dd = document.createElement('dd');
    dd.textContent = how;
    list.append(dt, dd);
  }
  return list;
}

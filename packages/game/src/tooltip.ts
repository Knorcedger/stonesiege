// One styled tooltip surface for every DOM control in the game. Native `title`
// attributes are deliberately removed: their timing, typography, and placement
// vary by browser and clash with StoneSiege's parchment/wood UI.

const STYLE_ID = 'bf-game-tooltip-style';
const TIP_ID = 'bf-game-tooltip';
const BOUND = 'bfTooltipBound';
let dismissBound = false;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;

/** How long a tip opened by touch stays up once the finger is off the screen. */
export const TOUCH_TIP_MS = 2500;
/** Holding a control this long asks what it does instead of using it. */
export const TOUCH_TIP_HOLD_MS = 450;

export type TooltipTrigger = 'hover' | 'focus' | 'hold';

/**
 * A finger has no hover: pointerenter and focus both fire on every tap, so tips
 * on touch open only when the player holds the control. Mouse and pen keep
 * hover, and focus opens a tip only when it came from the keyboard.
 */
export function tooltipOpensOn(trigger: TooltipTrigger, pointerType: string, focusVisible = false): boolean {
  switch (trigger) {
    case 'hover': return pointerType !== 'touch';
    case 'focus': return focusVisible;
    case 'hold': return pointerType === 'touch';
  }
}

const TOOLTIP_CSS = `
.bf-game-tooltip {
  position:fixed; z-index:1000; max-width:min(280px,calc(100vw - 16px));
  padding:7px 10px; box-sizing:border-box; pointer-events:none; display:none;
  white-space:pre-line; color:#1A1208; background:#DABE8D;
  border:1px solid #B99A6B; border-radius:3px;
  box-shadow:0 0 0 1px #8A6414 inset, 0 3px 10px rgba(10,8,5,.45);
  font:14px/1.4 "Alegreya Sans","Trebuchet MS",sans-serif; letter-spacing:.15px;
}
`;

function ensureTip(): HTMLDivElement {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = TOOLTIP_CSS;
    document.head.appendChild(style);
  }
  let tip = document.getElementById(TIP_ID) as HTMLDivElement | null;
  if (!tip) {
    tip = document.createElement('div');
    tip.id = TIP_ID;
    tip.className = 'bf-game-tooltip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  if (!dismissBound) {
    dismissBound = true;
    // A click can remove its own control (screen navigation / card rebuild), so
    // dismiss before the DOM changes rather than waiting for pointerleave.
    document.addEventListener('pointerdown', hideGameTooltip, { capture: true });
    window.addEventListener('blur', hideGameTooltip);
  }
  return tip;
}

/** Show text next to an element, clamped inside the viewport. */
export function showGameTooltip(text: string, anchor: HTMLElement, dismissAfterMs?: number): void {
  if (!text) return;
  const tip = ensureTip();
  clearDismissTimer();
  if (dismissAfterMs !== undefined) dismissTimer = setTimeout(hideGameTooltip, dismissAfterMs);
  tip.textContent = text;
  tip.style.display = 'block';
  const a = anchor.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  const margin = 8;
  // Controls in the right-side command card must explain themselves without
  // covering that card's production queue. Prefer a fully side-by-side tooltip
  // there; use the normal below/above placement elsewhere.
  if (a.left + a.width / 2 > window.innerWidth * 0.62
    && a.left - t.width - margin >= margin) {
    const left = a.left - t.width - margin;
    const top = Math.max(margin, Math.min(
      window.innerHeight - t.height - margin,
      a.top + a.height / 2 - t.height / 2,
    ));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    return;
  }
  let left = a.left + a.width / 2 - t.width / 2;
  left = Math.max(margin, Math.min(window.innerWidth - t.width - margin, left));
  let top = a.bottom + 8;
  if (top + t.height > window.innerHeight - margin) top = a.top - t.height - 8;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.max(margin, Math.round(top))}px`;
}

function clearDismissTimer(): void {
  if (dismissTimer) clearTimeout(dismissTimer);
  dismissTimer = null;
}

export function hideGameTooltip(): void {
  clearDismissTimer();
  const tip = document.getElementById(TIP_ID) as HTMLDivElement | null;
  if (tip) tip.style.display = 'none';
}

/** Bind or update a StoneSiege tooltip. Safe to call repeatedly for dynamic labels. */
export function setGameTooltip(
  el: HTMLElement,
  text: string,
  /** Set when the control already gives a long press its own meaning. */
  opts: { ownHold?: boolean } = {},
): void {
  // HUD panels re-assert their tooltips every frame. Once an element is bound and
  // already carries this exact text, every write below would be a no-op that still
  // costs three DOM attribute mutations — and attribute writes are what make a
  // per-frame HUD refresh expensive on a phone.
  if (el.dataset[BOUND] && el.dataset.bfTooltip === text) return;
  el.removeAttribute('title');
  el.dataset.bfTooltip = text;
  el.setAttribute('aria-label', text.split('\n')[0]);
  if (el.dataset[BOUND]) return;
  el.dataset[BOUND] = '1';
  const tipText = (): string => el.dataset.bfTooltip ?? '';
  el.addEventListener('pointerenter', (event) => {
    if (tooltipOpensOn('hover', event.pointerType)) showGameTooltip(tipText(), el);
  });
  el.addEventListener('pointerleave', (event) => {
    // A lifted finger also "leaves"; its tip closes on the timer instead.
    if (event.pointerType !== 'touch') hideGameTooltip();
  });
  el.addEventListener('focus', () => {
    if (tooltipOpensOn('focus', '', el.matches(':focus-visible'))) showGameTooltip(tipText(), el);
  });
  el.addEventListener('blur', hideGameTooltip);
  if (!opts.ownHold) bindHoldToExplain(el, tipText);
}

/** Touch: hold to read the tip. The release that follows must not use the control. */
function bindHoldToExplain(el: HTMLElement, tipText: () => string): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let explaining = false;
  const cancel = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  el.addEventListener('pointerdown', (event) => {
    cancel();
    explaining = false;
    if (!tooltipOpensOn('hold', event.pointerType)) return;
    timer = setTimeout(() => {
      timer = null;
      if (!el.isConnected || !tipText()) return;
      explaining = true;
      showGameTooltip(tipText(), el); // stays while held, so long tips can be read
    }, TOUCH_TIP_HOLD_MS);
  });
  const release = (): void => {
    cancel();
    if (explaining) {
      setTimeout(() => { explaining = false; }, 400); // the release's own click has come by then
      clearDismissTimer();
      dismissTimer = setTimeout(hideGameTooltip, TOUCH_TIP_MS);
    }
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('click', (event) => {
    if (!explaining) return;
    explaining = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
}

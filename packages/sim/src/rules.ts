/**
 * Revision of the simulation rules, stamped into every saved match.
 *
 * A save is rebuilt by replaying its orders, which only works under the rules
 * they were given under. Raise this whenever a change makes the same orders
 * play out differently, so older saves take the update-safe path instead of
 * replaying into another match. `savedMatches.test.ts` in packages/game fails
 * when that has been forgotten.
 *
 * 1: up to 0.1.2 (those saves carry no stamp). 2: 0.1.3.
 */
export const SIM_RULES_REVISION = 2;

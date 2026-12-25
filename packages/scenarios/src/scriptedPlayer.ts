// Test support: plays a campaign chapter headlessly with the real simulation, trigger
// runtime and authored enemy AI, using only commands a person could give. It never edits
// state or completes objectives directly.
//
//   idle    puts the phone down after the briefing
//   charge  a beginner: selects everyone, protagonist included, and attack-moves at the
//           nearest enemy (or straight down the road) whenever they stop
//   lone    the worst beginner mistake: only the protagonist goes, straight at the enemy
//   steady  a careful player: protagonist behind the line, engines behind the screen,
//           lets field armies come on, stays with the escort

import { createGame, fp } from '@bf/sim';
import type { Command, Entity, EntityId, SimEvent } from '@bf/sim/types';
import { applyAiProfile, attackNow, createBot, type AiProfile, type Bot } from '@bf/ai';
import { campaignGameData } from './heroes';
import { loadScenario } from './loader';
import type { Rect, ScenarioDef } from './schema';
import { TriggerRuntime, type ScenarioOps } from './triggers';

export type PlayStyle = 'idle' | 'charge' | 'lone' | 'steady';
export type EndingKind = 'arrive' | 'battle' | 'siege' | 'defend' | 'lastStand';

export interface PlayResult {
  outcome: 'victory' | 'defeat' | 'unfinished';
  reason: string;
  seconds: number;
  /** Trigger ids in the order they first fired, with the second each did. */
  fired: Array<[id: string, second: number]>;
  objectives: Record<string, string | undefined>;
  mine: number;
  foes: number;
}

const TICKS_PER_SECOND = 20;
const ORDER_EVERY = 100;
const REPLACEMENTS: Record<string, string> = { barracks: 'spearman', stable: 'knight', archeryRange: 'archer' };
const HEROES = ['protagonist', 'protagonist-2', 'wallace', 'wallace-2'];
const TARGETS = ['campaign-target', 'heselrig', 'ormesby_hall'];
const ENGINES = new Set(['trebuchet', 'mangonel', 'batteringRam']);

const alive = (entity: Entity | undefined): entity is Entity => (
  entity !== undefined && entity.hp > 0 && entity.activity !== 'dying'
);
const middle = (area: Rect) => ({ x: area.x + area.w / 2, y: area.y + area.h / 2 });
const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const tile = (entity: Entity) => ({ x: entity.tileX, y: entity.tileY });

export function endingKind(scenario: ScenarioDef): EndingKind {
  const victory = scenario.triggers.find((trigger) => trigger.effects.some((effect) => effect.kind === 'victory'));
  if (!victory) throw new Error(`${scenario.id}: no victory trigger`);
  if (scenario.triggers.some((trigger) => trigger.id === 'host-beaten')) return 'battle';
  const first = victory.conditions[0];
  if (first.kind === 'entitiesInArea') return 'arrive';
  if (first.kind === 'refsDestroyed') return 'battle';
  if (first.kind === 'timerSeconds') return 'defend';
  return first.kind === 'refDestroyed' && first.ref === 'protagonist' ? 'lastStand' : 'siege';
}

export function playChapter(
  scenario: ScenarioDef, style: PlayStyle, seed: number, maxSeconds = 1500,
): PlayResult {
  const { start, meta } = loadScenario(scenario, campaignGameData);
  const game = createGame({
    seed, map: start, players: meta.playerSetups, popCap: meta.popCap,
    ...(meta.maxAge !== undefined ? { maxAge: meta.maxAge } : {}),
  });
  const { state } = game;
  const bots = new Map<number, Bot>();
  meta.players.forEach((player, index) => {
    if (index > 0) {
      bots.set(index + 1, createBot(game, index + 1, {
        profile: player.aiProfile ?? 'passive', difficulty: 'standard', seed,
      }));
    }
  });
  let outcome: PlayResult['outcome'] = 'unfinished';
  let reason = '';
  const ops: ScenarioOps = {
    tick: () => state.tick,
    getEntityByRef(ref) {
      const id = state.refs.get(ref);
      const entity = id === undefined ? undefined : state.entities.get(id);
      return alive(entity) ? {
        id: entity.id, defId: entity.defId, player: entity.player,
        tileX: entity.tileX, tileY: entity.tileY, hp: entity.hp,
      } : null;
    },
    countEntities: (query) => game.ops!.getCounts(query),
    getAge: (player) => state.players[player]?.age ?? 'dark',
    getResource: (player, type) => state.players[player]?.stockpile[type] ?? 0,
    hasResearched: (player, techId) => state.players[player]?.researchedTechs.includes(techId) ?? false,
    isDefeated: (player) => state.players[player]?.defeated ?? false,
    spawn: (entities) => void game.ops!.spawn(entities),
    changeOwner(refs, toPlayer) {
      const ids = refs.map((ref) => state.refs.get(ref)).filter((id): id is EntityId => id !== undefined);
      if (ids.length > 0) game.ops!.changeOwner(ids, toPlayer);
    },
    revealArea: (player, area) => game.ops!.revealArea(player, area),
    addResources: (player, amounts) => game.ops!.addResources(player, amounts),
    setAiProfile(player, profile) {
      const bot = bots.get(player);
      if (bot) applyAiProfile(bot, profile as AiProfile);
    },
    aiAttackNow(player, area) {
      const bot = bots.get(player);
      if (bot) attackNow(bot, area);
    },
    message() {}, panCamera() {}, objectiveAdded() {}, objectiveCompleted() {}, objectiveFailed() {}, playSting() {},
    victory() { outcome = 'victory'; },
    defeat(why) { outcome = 'defeat'; reason = why ?? ''; },
  };
  const runtime = new TriggerRuntime(scenario, ops);

  const kind = endingKind(scenario);
  const arrival = (id: string) => {
    const condition = scenario.triggers.find((trigger) => trigger.id === id)?.conditions[0];
    return condition?.kind === 'entitiesInArea' ? middle(condition.area) : undefined;
  };
  const victoryAt = arrival('victory');
  const outward = arrival('reached-goal');
  const halt = arrival('halt-held');
  const camp = scenario.startCamera ?? { x: 36, y: 36 };
  const lastArrival = Math.max(0, ...scenario.triggers.flatMap((trigger) => (
    trigger.effects.some((effect) => effect.kind === 'spawn') && !trigger.loop
      ? trigger.conditions.flatMap((c) => (c.kind === 'timerSeconds' ? [c.seconds] : [])) : []
  )));
  const units = (player: number) => [...state.entities.values()].filter((entity) => (
    entity.player === player && entity.kind === 'unit' && alive(entity) && entity.garrisonedIn === undefined
  ));
  const byRef = (ref: string) => {
    const id = state.refs.get(ref);
    const entity = id === undefined ? undefined : state.entities.get(id);
    return alive(entity) ? entity : undefined;
  };
  const firstOf = (refs: string[]) => refs.map(byRef).find((entity) => entity !== undefined);
  const center = (group: Entity[]) => ({
    x: group.reduce((sum, unit) => sum + unit.tileX, 0) / group.length,
    y: group.reduce((sum, unit) => sum + unit.tileY, 0) / group.length,
  });
  const nearest = (from: { x: number; y: number }, group: Entity[]) => group.reduce<Entity | undefined>(
    (best, unit) => (!best || gap(tile(unit), from) < gap(tile(best), from) ? unit : best), undefined,
  );
  const order = (
    command: 'move' | 'attackMove', group: Entity[], to: { x: number; y: number },
  ): Command[] => (group.length === 0 ? [] : [{
    kind: command, player: 1, units: group.map((unit) => unit.id),
    x: fp(Math.round(to.x)), y: fp(Math.round(to.y)), formation: 'rectangle',
  }]);
  const idleOf = (group: Entity[]) => group.filter((unit) => unit.activity === 'idle');
  const destination = () => (
    halt && !runtime.hasFired('halt-held') ? halt
      : outward && !runtime.hasFired('reached-goal') ? outward : victoryAt ?? camp
  );

  const charge = (): Command[] => {
    const all = units(1).filter((unit) => unit.defId !== 'villager' || kind === 'arrive');
    const idle = idleOf(all);
    if (idle.length === 0) return [];
    if (kind === 'arrive' || runtime.hasFired('host-beaten')) {
      return order('attackMove', idle.filter((unit) => gap(tile(unit), destination()) > 3), destination());
    }
    const target = nearest(center(all), units(2)) ?? firstOf(TARGETS);
    if (!target) return [];
    return target.kind === 'building'
      ? [{ kind: 'attack', player: 1, units: idle.map((unit) => unit.id), targetId: target.id }]
      : order('attackMove', idle, tile(target));
  };

  const lone = (): Command[] => {
    const hero = firstOf(HEROES);
    if (!hero || hero.activity !== 'idle') return [];
    const standing = [...state.entities.values()].filter((entity) => entity.player === 2 && alive(entity));
    const target = nearest(tile(hero), units(2)) ?? nearest(tile(hero), standing);
    if (target?.kind === 'building') return [{ kind: 'attack', player: 1, units: [hero.id], targetId: target.id }];
    return target ? order('attackMove', [hero], tile(target)) : [];
  };

  const steady = (): Command[] => {
    const hero = firstOf(HEROES);
    const all = units(1).filter((unit) => unit.id !== hero?.id);
    const army = all.filter((unit) => unit.defId !== 'villager' && !ENGINES.has(unit.defId));
    const foes = units(2);
    const second = state.tick / TICKS_PER_SECOND;
    const defendAround = (post: { x: number; y: number }, reach: number): Command[] => {
      const threat = nearest(post, foes);
      if (threat && gap(tile(threat), post) < reach) return order('attackMove', idleOf(army), tile(threat));
      return order('attackMove', idleOf(army).filter((unit) => gap(tile(unit), post) > 6), post);
    };
    switch (kind) {
      case 'arrive': {
        const followers = [...(hero ? [hero] : []), ...all.filter((unit) => unit.defId === 'villager')];
        const to = destination();
        if (army.length === 0) return order('move', followers, to);
        const main = center(army);
        const fighting = foes.some((foe) => gap(tile(foe), main) < 9);
        // Follow the column, hang back from a fight, and only walk in once the ground is clear.
        const away = Math.max(1, gap(main, camp));
        const follow = fighting
          ? { x: main.x + ((camp.x - main.x) * 6) / away, y: main.y + ((camp.y - main.y) * 6) / away }
          : gap(main, to) < 7 ? to : main;
        return [
          ...order('attackMove', idleOf(army).filter((unit) => gap(tile(unit), to) > 3), to),
          ...order('move', followers.filter((unit) => gap(tile(unit), follow) > 3), follow),
        ];
      }
      case 'battle':
        if (runtime.hasFired('host-beaten')) return order('attackMove', idleOf(army), destination());
        if (second < lastArrival + 45) return defendAround(camp, 17);
        if (army.length === 0 || foes.length === 0) return [];
        return order('attackMove', idleOf(army), tile(nearest(center(army), foes)!));
      case 'siege': {
        const target = firstOf(TARGETS);
        if (!target) return [];
        const engines = idleOf(all.filter((unit) => ENGINES.has(unit.defId)));
        const threat = army.length > 0 ? nearest(center(army), foes) : undefined;
        const close = threat && gap(tile(threat), center(army)) < 16;
        return [
          ...order('attackMove', idleOf(army), close ? tile(threat) : tile(target)),
          ...(second > 25 && engines.length > 0
            ? [{ kind: 'attack' as const, player: 1 as const, units: engines.map((unit) => unit.id), targetId: target.id }]
            : []),
        ];
      }
      case 'defend': {
        const home = byRef('home');
        // Mounted leaders cannot garrison, so the town centre goes between them and the enemy.
        const shelter = (post: { x: number; y: number }) => {
          const threat = nearest(post, foes);
          const from = threat ? tile(threat) : { x: 36, y: 36 };
          const away = Math.max(1, gap(from, post));
          const inside = (value: number) => Math.min(67, Math.max(4, value));
          return {
            x: inside(post.x + 2 + ((post.x - from.x) * 6) / away),
            y: inside(post.y + 2 + ((post.y - from.y) * 6) / away),
          };
        };
        const drills = [...state.entities.values()].filter((entity) => (
          entity.player === 1 && entity.kind === 'building' && alive(entity) && entity.trainQueue?.length === 0
        ));
        return [
          ...(hero && home ? order('move', gap(tile(hero), shelter(tile(home))) > 3 ? [hero] : [], shelter(tile(home))) : []),
          ...drills.flatMap((building): Command[] => {
            const defId = REPLACEMENTS[building.defId];
            return defId ? [{ kind: 'train', player: 1, buildingId: building.id, defId }] : [];
          }),
          ...defendAround(home ? tile(home) : camp, 22),
        ];
      }
      case 'lastStand':
        return hero ? defendAround(tile(hero), 12) : [];
    }
  };

  const seen = new Set<string>();
  const fired: PlayResult['fired'] = [];
  let events: SimEvent[] = [];
  while (!runtime.isEnded && state.tick < maxSeconds * TICKS_PER_SECOND) {
    const commands: Command[] = [];
    if (style !== 'idle' && state.tick % ORDER_EVERY === 40) commands.push(...{ charge, lone, steady }[style]());
    for (const bot of bots.values()) commands.push(...bot.tick(events));
    events = game.advance(commands);
    runtime.tick(events);
    for (const trigger of scenario.triggers) {
      if (!seen.has(trigger.id) && runtime.hasFired(trigger.id)) {
        seen.add(trigger.id);
        fired.push([trigger.id, Math.round(state.tick / TICKS_PER_SECOND)]);
      }
    }
  }
  return {
    outcome, reason, fired,
    seconds: Math.round(state.tick / TICKS_PER_SECOND),
    objectives: Object.fromEntries(['primary', 'escort', 'withdraw'].map((id) => [id, runtime.objectiveState(id)])),
    mine: units(1).length,
    foes: units(2).length,
  };
}

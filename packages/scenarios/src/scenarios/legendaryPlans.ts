// Per-chapter variation spec for the generated historical campaigns: the ground, the
// starting forces, what happens halfway through, and how long it really takes. The factory
// in legendaryCampaigns.ts turns each plan into a scenario; nothing here contains logic.
//
// Conventions
// - `[def, count]` pairs are laid out in ranks of six from the party's top-left tile.
// - `foes` stand on the map from the start. An event's `foes` arrive with the event and, in a
//   field battle, must be beaten too.
// - `minutes` comes from measured runs: legendaryCampaigns.playthrough.test.ts fails when a
//   competent run falls outside the range printed on the chapter card.

import type { Rect } from '../schema';
import {
  bridge, coast, ford, ground, lake, marsh, resource, ridge, river, road, wood,
  type Climate, type Point, type TerrainFeature,
} from './legendaryTerrain';

export type Force = Array<[def: string, count: number]>;
export interface Party { at: Point; units: Force }

export interface PlanEvent {
  id: string;
  /** Seconds from the start of the chapter. */
  at?: number;
  /** Fires when the player's troops enter this ground: an ambush, or a town in sight. */
  enter?: Rect;
  speaker: string;
  text: string;
  /** Enemy parties that arrive. */
  foes?: Party[];
  /** Friendly parties that arrive under the player's command. */
  allies?: Party[];
  /** The first N units of `foes[0]` on the map change sides. */
  submits?: number;
  /** Where the enemy is ordered: the player's camp, the ground given, or wherever it finds them. */
  strike?: 'camp' | 'hunt' | Rect;
}

export interface ChapterPlan {
  climate?: Climate;
  foeCiv?: string;
  terrain: TerrainFeature[];
  camp: Point;
  army: Force;
  /** Detachments that start away from the main body. */
  detachments?: Party[];
  /** Civilians the player has to look after. */
  base?: Array<[def: string, x: number, y: number, ref?: string]>;
  foes: Party[];
  /** Enemy buildings; the one with ref `campaign-target` is the siege objective. */
  fort?: Array<[def: string, x: number, y: number, ref?: string]>;
  walls?: { x0: number; y0: number; x1: number; y1: number; gaps: Point[] };
  goal?: Rect;
  /** How many of these must arrive with the protagonist. */
  escort?: { defs: string[]; need: number; text: string };
  /**
   * A halt on the way: the protagonist has to reach this ground and hold it for `rest` seconds
   * while something the story needs is done there. Until then the destination does not count.
   */
  halt?: { at: Rect; rest: number; text: string; said: string; done: string };
  /** Field battle only: once the host is beaten, its ground has to be taken as well. */
  field?: string;
  /** The protagonist must also get back to camp after reaching the goal. */
  returns?: { text: string; said: string };
  events: PlanEvent[];
  /** When the opposition goes over to the attack, and how often it is renewed afterwards. */
  pressure: { from: number; every: number; party?: Party; strike?: 'camp' | 'hunt' };
  /** Seconds to hold: the whole mission when defending, nightfall in a last stand. */
  hold?: number;
  /** Last stand only: seconds the ring must stand before the protagonist's fall is history. */
  standFor?: number;
  /** Last stand only: what is said when the ring outlasts the host instead of falling. */
  stood?: string;
  /** Seconds at which the chapter's turning-point line is spoken. Default 35. */
  turn?: number;
  minutes: string;
}

const area = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
/** Ground around an ambush, used as the enemy's orders. */
const near = (x: number, y: number): Rect => {
  const left = Math.max(1, x - 8);
  const top = Math.max(1, y - 8);
  return area(left, top, Math.min(16, 71 - left), Math.min(16, 71 - top));
};

export const chapterPlans: Record<string, ChapterPlan> = {
  // ------------------------------------------------------------------ Henry V
  'henry-01-harfleur': {
    terrain: [
      coast('west', 5), river([[7, 26], [18, 24], [30, 27], [44, 24], [71, 28]]),
      ford([28, 23], [28, 31]), ford([54, 22], [54, 31]),
      wood(62, 48, 7, 9), wood(38, 58, 6, 5), wood(16, 10, 5, 4),
      road([15, 52], [22, 44], [28, 34], [29, 22], [36, 15]),
    ],
    camp: [14, 50],
    army: [['pikeman', 10], ['champion', 6], ['eliteLongbowman', 12], ['trebuchet', 2]],
    foes: [{ at: [32, 18], units: [['pikeman', 5], ['crossbowman', 4]] }],
    fort: [['castle', 36, 9, 'campaign-target'], ['guardTower', 32, 13], ['townCenter', 43, 13]],
    events: [
      {
        id: 'guns-landed', at: 50, speaker: 'Chronicle',
        text: 'Another engine and its crew have been landed from the fleet. They are on the shore beside the camp.',
        allies: [{ at: [10, 44], units: [['trebuchet', 1], ['pikeman', 4]] }],
      },
      {
        id: 'sally', at: 115, speaker: 'Chronicle',
        text: 'The garrison of Harfleur sallies out to burn the siege works!',
        foes: [{ at: [44, 19], units: [['knight', 2], ['pikeman', 4]] }], strike: 'camp',
      },
    ],
    pressure: { from: 200, every: 90, party: { at: [44, 18], units: [['knight', 3], ['pikeman', 4], ['crossbowman', 3]] } },
    minutes: '2–5 min',
  },
  'henry-02-somme': {
    terrain: [
      river([[1, 32], [14, 34], [28, 31], [44, 35], [58, 32], [71, 34]], 2),
      ford([14, 30], [14, 38]), ford([57, 28], [57, 37]),
      marsh(34, 40, 14, 3), wood(26, 52, 5, 6), wood(44, 20, 6, 5), wood(66, 50, 4, 9), wood(8, 14, 5, 6),
      road([13, 60], [26, 60], [40, 52], [52, 45], [57, 36], [57, 26], [48, 12], [36, 8]),
    ],
    camp: [10, 57],
    army: [['pikeman', 12], ['champion', 8], ['eliteLongbowman', 12]],
    foes: [{ at: [11, 23], units: [['knight', 3], ['pikeman', 5], ['crossbowman', 4]] }],
    goal: area(26, 4, 16, 11),
    escort: {
      defs: ['pikeman', 'champion', 'eliteLongbowman'], need: 6,
      text: 'Bring at least 6 of the army across with Henry',
    },
    halt: {
      at: area(50, 38, 14, 9), rest: 35,
      text: 'Hold the bank at Voyennes while the broken causeway is mended',
      said: 'The causeway has been cut. Pull the doors and beams out of the village and fill the gap. Nobody crosses until it bears a cart.',
      done: 'The timbers are down and they hold. Three abreast, and quickly.',
    },
    events: [
      {
        id: 'vanguard', enter: area(49, 36, 17, 12), speaker: 'Chronicle',
        text: 'French riders on the far bank! Their vanguard has reached the ford at the same hour.',
        foes: [{ at: [54, 21], units: [['knight', 3], ['pikeman', 4], ['crossbowman', 3]] }], strike: near(57, 30),
      },
      {
        id: 'shadowed', enter: area(40, 8, 20, 18), speaker: 'Chronicle',
        text: 'The force from the lower crossing has marched along the bank with us. Fight through to the road.',
        foes: [{ at: [32, 17], units: [['knight', 3], ['crossbowman', 4]] }], strike: near(44, 14),
      },
    ],
    pressure: { from: 210, every: 75, strike: 'hunt', party: { at: [8, 20], units: [['knight', 4], ['pikeman', 4]] } },
    minutes: '2–5 min',
  },
  'henry-03-agincourt': {
    terrain: [
      ground('d', 36, 34, 12, 16), wood(14, 32, 9, 17), wood(58, 32, 9, 17),
      road([36, 66], [35, 52], [37, 36], [35, 20], [36, 6]),
    ],
    camp: [33, 52],
    army: [['champion', 6], ['pikeman', 12], ['eliteLongbowman', 18]],
    foes: [{ at: [33, 14], units: [['pikeman', 8], ['champion', 4], ['crossbowman', 4]] }],
    field: 'Advance and take the ground where the French line stood',
    events: [
      {
        id: 'baggage', at: 105, speaker: 'Chronicle',
        text: 'Riders behind us! They have come round Tramecourt wood to plunder the baggage.',
        foes: [{ at: [10, 62], units: [['knight', 4]] }], strike: 'camp',
      },
      {
        id: 'second-line', at: 160, speaker: 'Henry',
        text: 'Their second line is coming through the first. Stand where you are and let the mud do its work.',
        foes: [{ at: [33, 8], units: [['chevalier', 3], ['pikeman', 6], ['crossbowman', 4]] }], strike: 'camp',
      },
    ],
    pressure: { from: 80, every: 80 },
    turn: 80,
    minutes: '3–7 min',
  },
  'henry-04-normandy': {
    terrain: [
      river([[1, 40], [16, 36], [30, 40], [40, 30], [38, 14], [44, 1]]), river([[40, 30], [54, 34], [71, 24]]),
      ford([20, 33], [20, 42]), ford([36, 22], [43, 22]), ford([54, 30], [54, 38]),
      wood(62, 14, 6, 8), wood(10, 56, 5, 7), wood(34, 60, 7, 4),
      road([58, 58], [54, 46], [54, 30], [46, 23], [34, 22], [22, 18]),
    ],
    camp: [54, 55],
    army: [['pikeman', 14], ['champion', 10], ['eliteLongbowman', 16], ['trebuchet', 2]],
    foes: [
      { at: [20, 22], units: [['chevalier', 4], ['pikeman', 5], ['crossbowman', 4]] },
      { at: [50, 25], units: [['pikeman', 4], ['crossbowman', 4]] },
    ],
    fort: [
      ['castle', 14, 12, 'campaign-target'], ['guardTower', 48, 22, 'outwork'], ['guardTower', 24, 14],
      ['guardTower', 14, 20], ['townCenter', 7, 8], ['barracks', 24, 7],
    ],
    events: [
      {
        id: 'engineers', at: 75, speaker: 'Chronicle',
        text: 'The king’s engineers have come up the road from the coast with two more engines.',
        allies: [{ at: [63, 60], units: [['trebuchet', 2], ['pikeman', 4]] }],
      },
      {
        id: 'relief', at: 150, speaker: 'Chronicle',
        text: 'A Norman relief force has slipped across the western ford and is making for the camp.',
        foes: [{ at: [10, 44], units: [['chevalier', 4], ['pikeman', 5], ['crossbowman', 4]] }], strike: 'camp',
      },
    ],
    pressure: { from: 230, every: 80, party: { at: [10, 26], units: [['chevalier', 4], ['pikeman', 5], ['crossbowman', 4]] } },
    turn: 60,
    minutes: '2–5 min',
  },
  'henry-05-rouen': {
    climate: 'northern',
    terrain: [
      river([[1, 50], [16, 46], [30, 50], [46, 46], [58, 52], [71, 46]], 2),
      ford([24, 43], [24, 54]), ford([52, 43], [52, 55]),
      wood(10, 14, 6, 8), wood(62, 14, 6, 8), wood(38, 64, 6, 3),
      road([12, 60], [24, 56], [24, 42], [32, 36], [36, 30]), road([60, 38], [48, 34], [40, 30]),
    ],
    camp: [10, 57],
    army: [['pikeman', 12], ['champion', 6], ['eliteLongbowman', 12], ['trebuchet', 3]],
    detachments: [{ at: [60, 34], units: [['champion', 6], ['eliteLongbowman', 6]] }],
    foes: [{ at: [34, 32], units: [['chevalier', 4], ['pikeman', 8], ['crossbowman', 8]] }],
    fort: [
      ['castle', 35, 15, 'campaign-target'], ['townCenter', 28, 12], ['barracks', 43, 12],
      ['guardTower', 28, 24], ['guardTower', 45, 24], ['guardTower', 37, 25],
    ],
    walls: { x0: 24, y0: 8, x1: 49, y1: 28, gaps: [[35, 28], [36, 28], [37, 28], [38, 28], [24, 18], [24, 19], [49, 18], [49, 19], [49, 20]] },
    events: [
      {
        id: 'sortie', at: 90, speaker: 'Chronicle',
        text: 'The garrison has opened a gate against the eastern lines. They would rather die fighting than starve.',
        foes: [{ at: [52, 22], units: [['chevalier', 4], ['pikeman', 6]] }], strike: near(62, 36),
      },
      {
        id: 'french-relief', at: 170, speaker: 'Chronicle',
        text: 'Banners from the north. The French relief that Rouen has prayed for all winter has come at last.',
        foes: [{ at: [32, 3], units: [['chevalier', 6], ['crossbowman', 6]] }], strike: 'camp',
      },
    ],
    pressure: { from: 240, every: 80, party: { at: [52, 5], units: [['chevalier', 4], ['pikeman', 6], ['crossbowman', 4]] } },
    minutes: '2–5 min',
  },
  'henry-06-troyes': {
    terrain: [
      river([[40, 1], [36, 16], [42, 32], [36, 48], [42, 71]], 2), bridge([33, 34], [46, 34]),
      wood(22, 24, 8, 6), wood(24, 46, 8, 6), wood(56, 20, 5, 7), wood(56, 50, 6, 7),
      road([8, 36], [20, 35], [32, 34], [48, 34], [58, 36], [66, 34]),
    ],
    camp: [6, 33],
    army: [['cavalier', 8], ['champion', 8], ['eliteLongbowman', 12]],
    foes: [{ at: [48, 28], units: [['pikeman', 6], ['crossbowman', 5]] }],
    goal: area(60, 27, 11, 15),
    escort: {
      defs: ['cavalier', 'champion', 'eliteLongbowman'], need: 6,
      text: 'Arrive with at least 6 of the royal escort',
    },
    halt: {
      at: area(24, 31, 9, 9), rest: 35,
      text: 'Halt at the abbey of Saint-Denis and hold the road',
      said: 'Henry stops at Saint-Denis, where the kings of France are buried, and asks to hear the monks sing. The escort watches the trees.',
      done: 'The office is over. Over the bridge now, and on to Troyes.',
    },
    events: [
      {
        id: 'dauphinists', enter: area(16, 26, 14, 18), speaker: 'Chronicle',
        text: 'Men of the dauphin in the trees on both sides of the road! They will not have this treaty signed.',
        foes: [
          { at: [22, 22], units: [['pikeman', 5], ['crossbowman', 4]] },
          { at: [23, 46], units: [['knight', 4]] },
        ],
        strike: near(23, 35),
      },
      {
        id: 'burgundian-escort', enter: area(46, 26, 12, 16), speaker: 'Philip of Burgundy',
        text: 'My men will see you to the gate, cousin. The dauphin has one more company between here and the city.',
        allies: [{ at: [53, 41], units: [['knight', 4]] }],
        foes: [{ at: [56, 24], units: [['chevalier', 5], ['crossbowman', 5]] }], strike: near(54, 34),
      },
    ],
    pressure: { from: 180, every: 70, strike: 'hunt', party: { at: [6, 22], units: [['chevalier', 4], ['pikeman', 4]] } },
    minutes: '2–5 min',
  },

  // ----------------------------------------------------------- Harald Hardrada
  'hardrada-01-stiklestad': {
    terrain: [
      river([[34, 1], [30, 18], [36, 34], [30, 52], [36, 71]]), ford([27, 20], [35, 20]), ford([28, 46], [36, 46]),
      wood(20, 34, 7, 9), wood(46, 18, 7, 8), wood(48, 44, 7, 7), wood(12, 60, 6, 5),
      road([10, 16], [20, 19], [32, 20], [40, 30], [48, 33], [60, 44], [63, 54]),
    ],
    camp: [8, 13],
    army: [['eliteHousecarl', 8], ['arbalester', 6]],
    foes: [{ at: [6, 34], units: [['militia', 6]] }],
    goal: area(56, 46, 14, 16),
    escort: { defs: ['eliteHousecarl', 'arbalester'], need: 3, text: 'Get away with at least 3 of the household' },
    halt: {
      at: area(38, 24, 9, 9), rest: 40,
      text: 'Reach the farm in the woods and hold it while Harald’s wound is bound',
      said: 'A farmer opens his door and asks no names. Keep the yard clear while the wound is washed and bound.',
      done: 'He can stand, and he can walk. The farmer’s son knows the forest paths east.',
    },
    events: [
      {
        id: 'ford-watch', enter: area(20, 10, 9, 44), speaker: 'Chronicle',
        text: 'Farmers of the victors’ levy are watching the ford. There are not many of them. Break through.',
        foes: [{ at: [40, 22], units: [['spearman', 6], ['archer', 3]] }], strike: near(34, 21),
      },
      {
        id: 'forest-hunters', enter: area(44, 24, 16, 20), speaker: 'Rögnvald Brusason',
        text: 'Hunters in the trees ahead. Shields up around the boy, and keep walking.',
        foes: [{ at: [52, 26], units: [['militia', 6], ['archer', 3]] }], strike: near(54, 36),
      },
    ],
    pressure: { from: 75, every: 60, strike: 'hunt', party: { at: [4, 8], units: [['militia', 4], ['spearman', 2]] } },
    minutes: '2–5 min',
  },
  'hardrada-02-varangian': {
    climate: 'mediterranean', foeCiv: 'saracens',
    terrain: [
      coast('south', 7), coast('east', 4), ridge([22, 30], [30, 24], [40, 26]), ridge([46, 40], [52, 46]),
      ground('a', 36, 58, 22, 5), wood(10, 28, 5, 7), wood(28, 46, 5, 4),
      road([11, 54], [24, 52], [36, 44], [42, 32], [52, 22]),
    ],
    camp: [9, 50],
    army: [['eliteHousecarl', 12], ['cataphract', 4], ['arbalester', 8], ['trebuchet', 2]],
    foes: [{ at: [44, 26], units: [['mamluk', 3], ['pikeman', 6], ['crossbowman', 5]] }],
    fort: [['castle', 54, 12, 'campaign-target'], ['guardTower', 49, 18], ['townCenter', 46, 9]],
    events: [
      {
        id: 'imperial-engines', at: 60, speaker: 'Chronicle',
        text: 'Imperial galleys have put a third engine and its crew ashore below the camp.',
        allies: [{ at: [22, 58], units: [['trebuchet', 1], ['arbalester', 4]] }],
      },
      {
        id: 'horsemen', at: 125, speaker: 'Harald',
        text: 'Horsemen, along the shore. Leave the engines for a moment and turn the shields that way.',
        foes: [{ at: [52, 56], units: [['mamluk', 4], ['lightCavalry', 4]] }], strike: 'camp',
      },
    ],
    pressure: { from: 200, every: 90, party: { at: [58, 22], units: [['mamluk', 3], ['pikeman', 5], ['crossbowman', 3]] } },
    minutes: '1–4 min',
  },
  'hardrada-03-return': {
    terrain: [
      coast('west', 6), lake(40, 40, 9, 6), river([[48, 42], [58, 46], [71, 42]]), ford([58, 42], [58, 50]),
      ridge([20, 40], [26, 48], [24, 58]), wood(52, 60, 7, 5), wood(46, 22, 7, 6), wood(18, 14, 6, 6),
      road([60, 62], [58, 48], [54, 36], [42, 30], [30, 28], [20, 26]),
    ],
    camp: [58, 60],
    army: [['eliteHousecarl', 12], ['arbalester', 6]],
    base: [['villager', 64, 58], ['villager', 65, 58], ['villager', 64, 59], ['villager', 65, 59]],
    foes: [{ at: [36, 25], units: [['militia', 6], ['archer', 4]] }],
    goal: area(9, 18, 16, 16),
    escort: { defs: ['villager'], need: 2, text: 'Bring at least 2 of the 4 silver-bearers to the court' },
    halt: {
      at: area(52, 30, 10, 9), rest: 35,
      text: 'Rest the silver-bearers at the lakeside farm',
      said: 'The bearers put the chests down and cannot lift them again yet. Give them the time it takes to water a horse, and keep the road shut.',
      done: 'The chests are up again. The court is over the ridge to the west.',
    },
    events: [
      {
        id: 'silver-thieves', enter: area(50, 40, 18, 11), speaker: 'Chronicle',
        text: 'Word of the silver has run ahead of it. Raiders are at the ford, and they want the bearers, not Harald.',
        foes: [
          { at: [48, 52], units: [['militia', 6]] },
          { at: [64, 34], units: [['spearman', 4], ['archer', 4]] },
        ],
        strike: near(58, 45),
      },
      {
        id: 'magnus-men', enter: area(30, 20, 16, 18), speaker: 'Magnus the Good',
        text: 'My housecarls will bring you in, uncle. The men at the ridge are nobody’s, and I would be glad to see them gone.',
        allies: [{ at: [26, 20], units: [['housecarl', 5]] }],
        foes: [{ at: [40, 18], units: [['militia', 6], ['archer', 3]] }], strike: near(38, 28),
      },
    ],
    pressure: { from: 190, every: 75, strike: 'hunt', party: { at: [65, 66], units: [['militia', 6], ['archer', 2]] } },
    minutes: '2–5 min',
  },
  'hardrada-04-nisa': {
    terrain: [
      coast('west', 10), river([[12, 40], [28, 38], [44, 42], [58, 38], [71, 40]]),
      ford([22, 35], [22, 43]), ford([50, 36], [50, 45]), ground('a', 17, 36, 4, 28),
      wood(62, 56, 6, 7), wood(60, 18, 7, 7),
      road([26, 60], [24, 48], [22, 38], [28, 24], [30, 10]),
    ],
    camp: [24, 58],
    army: [['eliteHousecarl', 16], ['pikeman', 6], ['arbalester', 12]],
    foes: [{ at: [28, 14], units: [['housecarl', 8], ['pikeman', 6], ['crossbowman', 6]] }],
    foeCiv: 'norse',
    field: 'Take Sweyn’s landing ground',
    events: [
      {
        id: 'hakon', at: 80, speaker: 'Chronicle',
        text: 'Jarl Håkon’s ships have grounded beside ours. His men are ashore and forming on the left.',
        allies: [{ at: [16, 54], units: [['housecarl', 6]] }],
      },
      {
        id: 'danish-ships', at: 120, speaker: 'Chronicle',
        text: 'More Danish ships are beaching to the north. Sweyn is throwing in the crews he held back.',
        foes: [{ at: [16, 22], units: [['housecarl', 8], ['crossbowman', 6]] }], strike: 'camp',
      },
      {
        id: 'sweyn-guard', at: 170, speaker: 'Harald',
        text: 'That is Sweyn’s own guard on the eastern ford. Break them and the day is ours.',
        foes: [{ at: [48, 24], units: [['knight', 5], ['housecarl', 5]] }], strike: 'camp',
      },
    ],
    pressure: { from: 70, every: 70 },
    turn: 100,
    minutes: '4–8 min',
  },
  'hardrada-05-fulford': {
    climate: 'temperate',
    terrain: [
      river([[12, 1], [9, 20], [13, 40], [9, 56], [12, 71]], 3), marsh(58, 34, 11, 18),
      river([[14, 34], [28, 36], [42, 33], [48, 34]], 0), ford([20, 32], [20, 38]), ford([32, 32], [32, 38]), ford([42, 30], [42, 37]),
      wood(62, 62, 6, 5), wood(26, 6, 7, 3),
      road([34, 66], [32, 50], [32, 34], [34, 20], [38, 5]),
    ],
    camp: [30, 54],
    army: [['eliteHousecarl', 16], ['pikeman', 8], ['arbalester', 12]],
    foes: [
      { at: [22, 20], units: [['champion', 6], ['pikeman', 6], ['longbowman', 5]] },
      { at: [42, 20], units: [['pikeman', 6], ['longbowman', 4]] },
    ],
    field: 'Take the road to York',
    events: [
      {
        id: 'marsh-flank', at: 95, speaker: 'Tostig Godwinson',
        text: 'Morcar is trying the edge of the marsh. He knows this ground. So do I. Watch the right.',
        foes: [{ at: [60, 12], units: [['champion', 6], ['knight', 4]] }], strike: 'camp',
      },
      {
        id: 'late-allies', at: 130, speaker: 'Chronicle',
        text: 'The last of the ships’ crews have come up from Riccall. They are tired, but they are here.',
        allies: [{ at: [38, 66], units: [['housecarl', 8]] }],
      },
      {
        id: 'york-levy', at: 165, speaker: 'Chronicle',
        text: 'The gates of York have opened behind Edwin. The city’s levy is coming down the road.',
        foes: [{ at: [32, 9], units: [['militia', 8], ['longbowman', 6], ['knight', 3]] }], strike: 'camp',
      },
    ],
    pressure: { from: 60, every: 70 },
    turn: 110,
    minutes: '3–7 min',
  },
  'hardrada-06-stamford': {
    climate: 'temperate',
    terrain: [
      river([[30, 1], [34, 18], [30, 36], [35, 52], [30, 71]], 2), bridge([26, 36], [36, 36]), ford([30, 60], [38, 60]),
      wood(58, 14, 7, 6), wood(12, 58, 6, 6), marsh(24, 20, 4, 8),
      road([6, 36], [18, 35], [30, 36], [44, 37], [54, 48], [58, 66]),
    ],
    camp: [46, 34],
    army: [['eliteHousecarl', 14], ['pikeman', 6], ['arbalester', 8]],
    detachments: [{ at: [38, 35], units: [['eliteHousecarl', 3]] }],
    foes: [{ at: [10, 33], units: [['champion', 8], ['pikeman', 6], ['longbowman', 8], ['knight', 4]] }],
    events: [
      {
        id: 'southern-ford', at: 105, speaker: 'Tostig Godwinson',
        text: 'They have found the lower ford. We will have them on two sides now.',
        foes: [{ at: [24, 62], units: [['champion', 8], ['knight', 6]] }], strike: 'camp',
      },
      {
        id: 'eystein', at: 165, speaker: 'Eystein Orre',
        text: 'We ran from the ships in full mail, lord. Half of us fell on the road. The rest are yours.',
        allies: [{ at: [56, 62], units: [['housecarl', 10]] }],
      },
      {
        id: 'godwinson', at: 200, speaker: 'Chronicle',
        text: 'Harold Godwinson commits his housecarls. There is nothing behind them, and nothing behind you.',
        foes: [{ at: [8, 30], units: [['housecarl', 14], ['longbowman', 10], ['knight', 10]] }], strike: 'camp',
      },
    ],
    pressure: { from: 50, every: 45 },
    standFor: 200, hold: 330,
    stood: 'The ring never breaks. Godwinson’s host draws off to count its dead, and for one evening the bridge belongs to Harald. In the histories he fell here, and the Viking age fell with him.',
    turn: 108,
    minutes: '4–8 min',
  },

  // -------------------------------------------------------------- Joan of Arc
  'joan-01-chinon': {
    terrain: [
      river([[50, 1], [46, 18], [51, 36], [46, 54], [50, 71]]), bridge([43, 22], [54, 22]), ford([44, 52], [52, 52]),
      river([[24, 1], [28, 20], [22, 40], [26, 71]]), ford([22, 24], [31, 24]), ford([19, 48], [27, 48]),
      wood(58, 38, 6, 8), wood(37, 38, 7, 7), wood(36, 10, 6, 5), wood(12, 26, 6, 6),
      road([62, 12], [56, 20], [48, 22], [38, 23], [26, 24], [18, 36], [12, 52]),
    ],
    camp: [62, 10],
    army: [['eliteChevalier', 6], ['arbalester', 4]],
    foes: [{ at: [40, 26], units: [['spearman', 4], ['archer', 2]] }],
    goal: area(5, 46, 14, 14),
    escort: { defs: ['eliteChevalier', 'arbalester', 'chevalier'], need: 2, text: 'Arrive with at least 2 of the escort' },
    halt: {
      at: area(31, 50, 10, 9), rest: 45,
      text: 'Halt at Fierbois and hold the chapel while the horses rest',
      said: 'Sainte-Catherine-de-Fierbois. The horses are finished. Joan hears Mass and dictates a letter to the dauphin; the escort keeps the door.',
      done: 'The letter has gone ahead, and the horses will carry us again. Chinon is one river away.',
    },
    events: [
      {
        id: 'night-patrol', enter: area(28, 14, 14, 44), speaker: 'Jean de Metz',
        text: 'Burgundian patrol. They have seen the horses. Stay with us, Maid, and we will go through them.',
        foes: [{ at: [32, 14], units: [['spearman', 5], ['archer', 3]] }], strike: near(33, 23),
      },
      {
        id: 'loire-friends', enter: area(8, 28, 13, 18), speaker: 'Chronicle',
        text: 'Riders from Chinon have come out along the road, sent to see whether the story is true.',
        allies: [{ at: [8, 40], units: [['chevalier', 3]] }],
        foes: [{ at: [15, 28], units: [['militia', 5]] }], strike: near(14, 38),
      },
    ],
    pressure: { from: 80, every: 60, strike: 'hunt', party: { at: [62, 24], units: [['spearman', 3], ['scout', 2]] } },
    minutes: '1–4 min',
  },
  'joan-02-orleans': {
    terrain: [
      river([[1, 24], [18, 21], [36, 24], [54, 20], [71, 23]], 3), bridge([30, 18], [30, 29]),
      river([[24, 34], [30, 38], [37, 34]], 0), ford([30, 35], [30, 39]),
      wood(10, 46, 6, 8), wood(60, 36, 6, 5), wood(34, 62, 8, 4),
      road([56, 56], [44, 52], [34, 46], [30, 36], [30, 10]),
    ],
    camp: [54, 52],
    army: [['champion', 8], ['pikeman', 6], ['eliteChevalier', 4], ['arbalester', 8], ['trebuchet', 2]],
    foes: [{ at: [26, 41], units: [['longbowman', 6], ['pikeman', 4], ['champion', 3]] }],
    fort: [['castle', 29, 29, 'campaign-target'], ['guardTower', 24, 32], ['guardTower', 36, 31]],
    events: [
      {
        id: 'townsfolk', at: 60, speaker: 'Dunois',
        text: 'The town will not wait any longer. The militia is crossing in boats to join your banner.',
        allies: [{ at: [50, 28], units: [['pikeman', 6], ['arbalester', 4]] }],
      },
      {
        id: 'talbot', at: 130, speaker: 'Chronicle',
        text: 'An English column has left the western bastilles to relieve Les Tourelles.',
        foes: [{ at: [6, 34], units: [['champion', 5], ['longbowman', 5]] }], strike: near(32, 42),
      },
    ],
    pressure: { from: 200, every: 90, party: { at: [6, 32], units: [['champion', 4], ['longbowman', 4], ['knight', 2]] } },
    turn: 110,
    minutes: '2–5 min',
  },
  'joan-03-patay': {
    terrain: [
      wood(18, 36, 4, 5), wood(34, 30, 5, 2), wood(50, 38, 4, 5), wood(62, 18, 6, 6), wood(8, 16, 5, 7), wood(60, 60, 6, 5),
      ground('d', 36, 42, 9, 5), lake(20, 58, 4, 3),
      road([36, 66], [36, 50], [42, 34], [38, 18], [40, 5]), road([6, 26], [24, 24], [40, 22], [66, 28]),
    ],
    camp: [34, 57],
    army: [['eliteChevalier', 12], ['pikeman', 6], ['arbalester', 8]],
    foes: [
      { at: [26, 24], units: [['longbowman', 7]] },
      { at: [44, 24], units: [['longbowman', 6], ['pikeman', 3]] },
    ],
    field: 'Take the Janville road, where the archers stood',
    events: [
      {
        id: 'talbot-rearguard', at: 90, speaker: 'La Hire',
        text: 'Talbot is bringing the rearguard back to cover his archers. Hit them before they join.',
        foes: [{ at: [6, 22], units: [['champion', 6], ['longbowman', 4]] }], strike: near(34, 34),
      },
      {
        id: 'fastolf', at: 145, speaker: 'Chronicle',
        text: 'Fastolf’s horsemen appear on the Janville road. They have come to see whether anything can be saved.',
        foes: [{ at: [60, 27], units: [['knight', 6]] }], strike: 'camp',
      },
    ],
    pressure: { from: 110, every: 80 },
    turn: 50,
    minutes: '3–7 min',
  },
  'joan-04-reims': {
    terrain: [
      river([[1, 48], [18, 44], [34, 48], [52, 44], [71, 48]]), bridge([14, 42], [14, 49]), ford([50, 41], [50, 49]),
      river([[40, 1], [44, 16], [54, 24], [71, 22]]), ford([47, 14], [47, 27]),
      wood(36, 36, 6, 5), wood(62, 34, 5, 6), wood(12, 24, 6, 8), wood(36, 60, 8, 4),
      road([9, 62], [12, 50], [15, 40], [24, 30], [34, 26], [46, 22], [54, 12], [62, 10]),
    ],
    camp: [6, 60],
    army: [['eliteChevalier', 8], ['pikeman', 8], ['arbalester', 8]],
    foes: [{ at: [24, 21], units: [['pikeman', 6], ['crossbowman', 6]] }],
    fort: [['guardTower', 30, 20, 'troyes-tower'], ['house', 32, 16], ['house', 28, 15]],
    goal: area(55, 4, 14, 13),
    escort: { defs: ['eliteChevalier', 'pikeman', 'arbalester', 'crossbowman'], need: 12, text: 'Reach Reims with at least 12 of the army' },
    halt: {
      at: area(20, 26, 10, 9), rest: 40,
      text: 'Halt before Troyes and hold the ground until the town is settled',
      said: 'The army is hungry and Troyes has bread. Hold the road while the keys are handed over and the carts are loaded.',
      done: 'Bread in the carts and the keys in the king’s hand. The road to Reims is open.',
    },
    events: [
      {
        id: 'troyes-yields', enter: area(14, 24, 16, 14), speaker: 'Chronicle',
        text: 'Joan has ordered the ditch filled, and the garrison of Troyes has lost its nerve. The town opens its gates and its men join the march.',
        submits: 12,
      },
      {
        id: 'champagne-road', enter: area(36, 14, 14, 18), speaker: 'La Hire',
        text: 'Not every garrison read the same letter. English and Burgundians, across the river, both sides of the ford.',
        foes: [
          { at: [54, 27], units: [['champion', 6], ['longbowman', 6]] },
          { at: [48, 6], units: [['knight', 6]] },
        ],
        strike: near(46, 20),
      },
    ],
    pressure: { from: 200, every: 70, strike: 'hunt', party: { at: [6, 34], units: [['knight', 5], ['champion', 5]] } },
    minutes: '1–4 min',
  },
  'joan-05-paris': {
    terrain: [
      river([[1, 14], [18, 18], [34, 12], [52, 15], [71, 12]], 2), river([[22, 28], [36, 31], [52, 28]], 0),
      ford([32, 26], [32, 33]), ford([42, 26], [42, 33]), ridge([8, 34], [12, 42]), wood(60, 46, 6, 8), wood(18, 60, 7, 4),
      road([37, 62], [35, 48], [37, 32], [36, 24]),
    ],
    camp: [34, 58],
    army: [['champion', 10], ['eliteChevalier', 6], ['pikeman', 8], ['arbalester', 10]],
    foes: [{ at: [32, 20], units: [['longbowman', 4], ['pikeman', 5]] }],
    fort: [['guardTower', 28, 23, 'saint-honore'], ['guardTower', 45, 22]],
    walls: { x0: 26, y0: 19, x1: 47, y1: 25, gaps: [[35, 25], [36, 25], [37, 25], [38, 25], [26, 21], [26, 22], [47, 21], [47, 22]] },
    goal: area(29, 26, 16, 8),
    returns: {
      text: 'Withdraw to the camp at La Chapelle with Joan alive',
      said: 'The ditch is deeper than anyone told us, and there is no order to bring it down. Get Joan back to the camp.',
    },
    events: [
      {
        id: 'paris-crossbows', enter: area(24, 30, 26, 12), speaker: 'Chronicle',
        text: 'Crossbowmen line the wall above the ditch. They have been waiting all morning for this.',
        foes: [{ at: [29, 21], units: [['crossbowman', 4]] }],
      },
      {
        id: 'montmartre', at: 100, speaker: 'Chronicle',
        text: 'A Burgundian company has left by the western gate and is moving between the assault and the camp.',
        foes: [{ at: [14, 26], units: [['knight', 4], ['champion', 4]] }], strike: near(36, 48),
      },
    ],
    pressure: { from: 165, every: 55, strike: 'hunt', party: { at: [62, 28], units: [['knight', 4], ['champion', 4]] } },
    minutes: '2–5 min',
  },
  'joan-06-compiegne': {
    terrain: [
      river([[20, 1], [23, 18], [18, 36], [23, 54], [19, 71]], 2), bridge([16, 36], [27, 36]),
      marsh(32, 58, 7, 6), wood(56, 14, 7, 6), wood(60, 58, 6, 6),
      road([8, 36], [18, 36], [34, 36], [48, 32], [66, 34]),
    ],
    camp: [34, 33],
    army: [['eliteChevalier', 8], ['pikeman', 8], ['arbalester', 8]],
    base: [['castle', 7, 33, 'compiegne']],
    foes: [{ at: [58, 30], units: [['knight', 5], ['pikeman', 8], ['crossbowman', 7]] }],
    events: [
      {
        id: 'clairoix', at: 100, speaker: 'Chronicle',
        text: 'Burgundian horse are coming down from Clairoix, between the sortie and the bridge.',
        foes: [{ at: [28, 8], units: [['chevalier', 8], ['crossbowman', 4]] }], strike: 'camp',
      },
      {
        id: 'boatmen', at: 150, speaker: 'Guillaume de Flavy',
        text: 'I can spare you the archers from the boats, and no one else. Get the rearguard to the bridge.',
        allies: [{ at: [26, 41], units: [['arbalester', 8]] }],
      },
      {
        id: 'english-venette', at: 190, speaker: 'Chronicle',
        text: 'The English from Venette have reached the causeway. The gate behind Joan begins to close.',
        foes: [{ at: [40, 64], units: [['champion', 12], ['longbowman', 10], ['knight', 8]] }], strike: 'camp',
      },
    ],
    pressure: { from: 55, every: 45 },
    standFor: 190, hold: 320,
    stood: 'The rearguard holds until the pursuit loses heart, and Joan is the last to cross the bridge. In the histories the gate closed first: she was taken outside it, and burned at Rouen in 1431.',
    turn: 103,
    minutes: '3–7 min',
  },

  // ------------------------------------------------------------- Genghis Khan
  'genghis-01-empty-camp': {
    terrain: [
      river([[1, 52], [16, 56], [30, 52], [46, 57], [71, 52]]), ford([24, 49], [24, 58]), ford([50, 53], [50, 60]),
      ridge([8, 10], [14, 16], [12, 26]), wood(56, 24, 6, 8), wood(30, 14, 5, 4),
      resource('B', 30, 40), resource('G', 18, 30), resource('S', 40, 44),
      road([24, 36], [40, 32], [58, 36], [68, 34]),
    ],
    camp: [30, 32],
    army: [['eliteMangudai', 6], ['lightCavalry', 8]],
    base: [
      ['townCenter', 22, 32, 'home'], ['house', 18, 38], ['house', 26, 40], ['stable', 18, 25],
      ['villager', 27, 33], ['villager', 27, 34], ['villager', 27, 35], ['villager', 27, 36], ['villager', 28, 37], ['villager', 28, 38],
    ],
    foes: [{ at: [62, 32], units: [['lightCavalry', 5]] }],
    events: [
      {
        id: 'tayichiud', at: 95, speaker: 'Hoelun',
        text: 'Tayichi’ud, across the river, with a ram to pull the camp down. Do not wait for them behind the carts.',
        foes: [{ at: [22, 62], units: [['spearman', 6], ['archer', 4], ['batteringRam', 1]] }], strike: 'camp',
      },
      {
        id: 'boorchu', at: 130, speaker: 'Bo’orchu',
        text: 'You asked for help finding eight horses. I have brought my own, and some friends.',
        allies: [{ at: [12, 32], units: [['mangudai', 4]] }],
      },
      {
        id: 'last-raid', at: 175, speaker: 'Chronicle',
        text: 'One more raid, from the east, and the largest. If the camp stands after this they will leave it alone.',
        foes: [{ at: [64, 30], units: [['lightCavalry', 10], ['spearman', 6], ['archer', 5], ['batteringRam', 2]] }], strike: 'camp',
      },
    ],
    pressure: { from: 45, every: 60 },
    hold: 270,
    turn: 134,
    minutes: '4–8 min',
  },
  'genghis-02-borte': {
    terrain: [
      river([[14, 71], [18, 54], [30, 44], [48, 42], [71, 36]]), ford([22, 45], [22, 55]), ford([40, 39], [40, 47]), ford([60, 35], [60, 43]),
      ridge([24, 8], [30, 14], [28, 22]), wood(12, 24, 6, 9), wood(62, 58, 6, 6),
      road([36, 62], [40, 50], [40, 38], [46, 24], [50, 14]),
    ],
    camp: [34, 60],
    army: [['eliteMangudai', 12], ['lightCavalry', 6]],
    foes: [{ at: [44, 24], units: [['lightCavalry', 5], ['spearman', 5], ['archer', 5]] }],
    fort: [
      ['townCenter', 49, 10, 'campaign-target'], ['house', 42, 9], ['house', 44, 15], ['house', 57, 9], ['house', 57, 15],
      ['watchTower', 47, 18],
    ],
    events: [
      {
        id: 'allies-ride', at: 40, speaker: 'Jamukha',
        text: 'Toghrul is on your left and I am on your right. The Merkit are still asleep, my anda.',
        allies: [
          { at: [12, 46], units: [['lightCavalry', 8]] },
          { at: [62, 46], units: [['mangudai', 6]] },
        ],
      },
      {
        id: 'merkit-riders', at: 120, speaker: 'Chronicle',
        text: 'Merkit riders are coming in from the northern pastures, too late to save the camp and early enough to hurt us.',
        foes: [{ at: [62, 12], units: [['lightCavalry', 6], ['archer', 3]] }], strike: near(48, 22),
      },
    ],
    pressure: { from: 190, every: 80, party: { at: [64, 8], units: [['lightCavalry', 6], ['archer', 3]] } },
    turn: 44,
    minutes: '1–4 min',
  },
  'genghis-03-kereit': {
    terrain: [
      ridge([1, 24], [12, 28], [22, 24]), ridge([50, 48], [60, 44], [71, 47]), lake(36, 36, 5, 4),
      ground('d', 36, 12, 16, 6), wood(62, 12, 5, 6), wood(10, 44, 5, 4),
      road([16, 60], [22, 46], [28, 32], [40, 20], [44, 8]),
    ],
    camp: [14, 57],
    army: [['eliteMangudai', 14], ['lightCavalry', 8]],
    foes: [
      { at: [26, 18], units: [['lightCavalry', 6], ['archer', 4]] },
      { at: [42, 14], units: [['mangudai', 5], ['spearman', 6]] },
    ],
    field: 'Take Toghrul’s golden tent',
    events: [
      {
        id: 'clans-submit', at: 85, speaker: 'Chronicle',
        text: 'Kereit horsemen are riding across the field with their bows cased. A clan has chosen its new khan.',
        allies: [{ at: [6, 32], units: [['mangudai', 5]] }],
      },
      {
        id: 'toghrul-guard', at: 135, speaker: 'Temüjin',
        text: 'That is Toghrul’s own guard. He called me son. Let anyone who lays down his bow live.',
        foes: [{ at: [58, 22], units: [['mangudai', 6], ['lightCavalry', 6]] }], strike: 'camp',
      },
    ],
    pressure: { from: 80, every: 70 },
    turn: 88,
    minutes: '3–7 min',
  },
  'genghis-04-naiman': {
    terrain: [
      ridge([16, 30], [24, 22], [34, 26]), ridge([46, 26], [54, 20], [64, 28]), ridge([8, 10], [18, 8]),
      wood(40, 6, 8, 3), wood(8, 50, 4, 7), ground('n', 58, 8, 11, 5), ground('n', 10, 16, 7, 5),
      road([36, 64], [38, 48], [40, 32], [40, 20], [36, 8]),
    ],
    camp: [34, 58],
    army: [['eliteMangudai', 18], ['lightCavalry', 12]],
    foes: [
      { at: [36, 15], units: [['mangudai', 6], ['spearman', 6]] },
      { at: [10, 22], units: [['lightCavalry', 7]] },
      { at: [60, 34], units: [['lightCavalry', 7]] },
    ],
    field: 'Climb to the Naiman camp and take it',
    events: [
      {
        id: 'jamukha', at: 95, speaker: 'Jamukha',
        text: 'I told the Naiman what your four hounds do to a battle line, anda. They did not enjoy it. Here are my riders all the same.',
        foes: [{ at: [60, 12], units: [['mangudai', 8], ['lightCavalry', 4]] }], strike: 'camp',
      },
      {
        id: 'coalition-splits', at: 145, speaker: 'Chronicle',
        text: 'Jamukha has left the coalition in the night. Some of the clans that came with him are changing sides.',
        allies: [{ at: [8, 38], units: [['mangudai', 6], ['lightCavalry', 4]] }],
      },
      {
        id: 'tayang-khan', at: 175, speaker: 'Chronicle',
        text: 'Tayang Khan brings the last Naiman banners down off the mountain.',
        foes: [{ at: [38, 11], units: [['mangudai', 6], ['champion', 6], ['lightCavalry', 6]] }], strike: 'camp',
      },
    ],
    pressure: { from: 60, every: 65 },
    turn: 148,
    minutes: '3–7 min',
  },
  'genghis-05-zhongdu': {
    climate: 'temperate',
    terrain: [
      river([[71, 48], [54, 50], [40, 46], [24, 50], [1, 46]]), ford([18, 45], [18, 54]), ford([46, 44], [46, 53]),
      ridge([6, 8], [16, 5], [26, 9]), wood(10, 28, 6, 7), wood(62, 34, 5, 5), wood(34, 64, 8, 3),
      road([57, 62], [48, 52], [46, 40], [46, 30], [48, 22]),
    ],
    camp: [54, 58],
    army: [['eliteMangudai', 14], ['lightCavalry', 8], ['champion', 8], ['trebuchet', 3]],
    foes: [{ at: [44, 34], units: [['champion', 6], ['pikeman', 8], ['crossbowman', 7]] }],
    fort: [
      ['castle', 46, 12, 'campaign-target'], ['townCenter', 38, 9], ['barracks', 54, 9], ['guardTower', 41, 22], ['guardTower', 53, 22],
    ],
    walls: { x0: 34, y0: 6, x1: 60, y1: 26, gaps: [[46, 26], [47, 26], [48, 26], [49, 26], [34, 16], [34, 17], [60, 16], [60, 17]] },
    events: [
      {
        id: 'defectors', at: 80, speaker: 'Chronicle',
        text: 'Khitan engineers have come over to the Khan with a trebuchet of their own. They built these walls.',
        allies: [{ at: [65, 56], units: [['trebuchet', 1], ['champion', 5]] }],
      },
      {
        id: 'jin-relief', at: 150, speaker: 'Chronicle',
        text: 'The Jin relief army is on the southern road. It has to be met before it reaches the engines.',
        foes: [{ at: [6, 58], units: [['knight', 5], ['champion', 8], ['crossbowman', 6]] }], strike: 'camp',
      },
    ],
    pressure: { from: 240, every: 80, party: { at: [6, 36], units: [['knight', 5], ['pikeman', 6], ['crossbowman', 4]] } },
    turn: 60,
    minutes: '2–5 min',
  },
  'genghis-06-khwarazm': {
    climate: 'desert', foeCiv: 'saracens',
    terrain: [
      river([[44, 1], [40, 16], [46, 32], [40, 50], [46, 71]], 2), ford([37, 20], [46, 20]), ford([38, 42], [48, 42]), ford([38, 60], [48, 60]),
      wood(26, 32, 5, 6), wood(14, 56, 5, 4), ridge([56, 30], [64, 34]), ground('d', 14, 18, 11, 10),
      road([60, 58], [46, 59], [32, 50], [20, 34], [16, 22]),
    ],
    camp: [58, 54],
    army: [['eliteMangudai', 12], ['lightCavalry', 6], ['champion', 6], ['trebuchet', 3]],
    detachments: [{ at: [58, 38], units: [['eliteMangudai', 6]] }, { at: [58, 16], units: [['lightCavalry', 8]] }],
    foes: [
      { at: [20, 28], units: [['mamluk', 6], ['pikeman', 7], ['crossbowman', 7]] },
      { at: [32, 20], units: [['pikeman', 5], ['crossbowman', 4]] },
    ],
    fort: [
      ['castle', 12, 12, 'campaign-target'], ['townCenter', 5, 18], ['barracks', 20, 8], ['guardTower', 20, 16], ['guardTower', 13, 21],
    ],
    events: [
      {
        id: 'kyzylkum', at: 110, speaker: 'Chronicle',
        text: 'A Mongol column has crossed the red desert the Shah called impassable. It has come out behind the citadel.',
        allies: [{ at: [6, 36], units: [['eliteMangudai', 6]] }],
      },
      {
        id: 'turkic-guard', at: 155, speaker: 'Chronicle',
        text: 'The Shah’s Turkic guard rides out to break the siege line before it closes.',
        foes: [{ at: [24, 5], units: [['mamluk', 8], ['mangudai', 6]] }], strike: 'camp',
      },
    ],
    pressure: { from: 240, every: 80, party: { at: [26, 6], units: [['mamluk', 5], ['pikeman', 6], ['crossbowman', 4]] } },
    minutes: '2–5 min',
  },

  // ---------------------------------------------------------- Alexios Komnenos
  'alexios-01-dyrrhachion': {
    foeCiv: 'french',
    terrain: [
      coast('west', 9), lake(24, 24, 6, 5), river([[30, 24], [42, 28], [56, 24], [71, 28]]), ford([42, 24], [42, 32]), ford([60, 22], [60, 30]),
      wood(34, 44, 6, 6), wood(54, 40, 7, 6), ridge([46, 10], [54, 14]), wood(26, 8, 5, 4),
      road([20, 52], [32, 54], [44, 50], [44, 36], [42, 26], [50, 20], [62, 12]),
    ],
    camp: [18, 50],
    army: [['eliteCataphract', 6], ['pikeman', 6], ['arbalester', 6]],
    detachments: [{ at: [24, 38], units: [['housecarl', 6]] }],
    foes: [{ at: [18, 32], units: [['pikeman', 4], ['crossbowman', 4]] }],
    goal: area(56, 4, 14, 13),
    escort: {
      defs: ['eliteCataphract', 'pikeman', 'arbalester', 'housecarl'], need: 5,
      text: 'Save at least 5 men of the army',
    },
    halt: {
      at: area(22, 34, 9, 9), rest: 30,
      text: 'Reach the Varangians at the chapel and hold until they are clear',
      said: 'The Varangians charged too far and are penned round the chapel of Saint Michael. Hold a lane open for them.',
      done: 'They are out, those who can walk. Now for the hills, and do not look for the camp.',
    },
    events: [
      {
        id: 'norman-horse', at: 65, speaker: 'Chronicle',
        text: 'Norman knights are through the line. They are looking for the emperor’s banner.',
        foes: [{ at: [16, 26], units: [['knight', 3]] }], strike: 'hunt',
      },
      {
        id: 'crossing-held', enter: area(34, 30, 18, 18), speaker: 'Chronicle',
        text: 'Norman foot have reached the crossing first. They are few. Ride over them.',
        foes: [{ at: [42, 17], units: [['pikeman', 3], ['crossbowman', 3], ['militia', 3]] }], strike: near(43, 28),
      },
    ],
    pressure: { from: 130, every: 65, strike: 'hunt', party: { at: [14, 28], units: [['knight', 3], ['militia', 3]] } },
    minutes: '1–4 min',
  },
  'alexios-02-larissa': {
    foeCiv: 'french',
    terrain: [
      river([[1, 20], [16, 24], [30, 20], [42, 26], [56, 22], [71, 26]]), ford([22, 18], [22, 27]), ford([48, 20], [48, 29]),
      ridge([8, 42], [16, 38], [22, 42]), wood(38, 40, 6, 4), wood(60, 44, 5, 7), wood(30, 8, 5, 3),
      road([58, 62], [50, 50], [48, 34], [48, 22], [56, 12]),
    ],
    camp: [54, 58],
    army: [['eliteCataphract', 8], ['pikeman', 8], ['arbalester', 10], ['mangudai', 4]],
    foes: [{ at: [52, 12], units: [['pikeman', 6], ['crossbowman', 5], ['champion', 3]] }],
    fort: [['house', 60, 9], ['house', 63, 12], ['market', 60, 15]],
    field: 'Take Bohemond’s baggage camp',
    events: [
      {
        id: 'baggage-guard', at: 70, speaker: 'Alexios',
        text: 'Bohemond has taken the bait and gone after the wrong banner. His baggage has a handful of men on it.',
        allies: [{ at: [36, 56], units: [['mangudai', 5]] }],
      },
      {
        id: 'bohemond-returns', at: 130, speaker: 'Bohemond',
        text: 'It was a trick. Turn them round! Turn every horse round!',
        foes: [{ at: [8, 30], units: [['knight', 6], ['crossbowman', 3]] }], strike: 'camp',
      },
    ],
    pressure: { from: 100, every: 80 },
    minutes: '3–7 min',
  },
  'alexios-03-levounion': {
    climate: 'steppe', foeCiv: 'mongols',
    terrain: [
      river([[58, 71], [54, 54], [60, 38], [54, 22], [60, 1]]), ford([51, 46], [62, 46]), ford([52, 26], [62, 26]),
      ridge([12, 44], [20, 50], [30, 48]), wood(36, 60, 7, 4), wood(12, 12, 6, 6), ground('d', 30, 20, 10, 7),
      road([64, 46], [50, 44], [40, 34], [32, 22]),
    ],
    camp: [62, 48],
    army: [['eliteCataphract', 10], ['pikeman', 6], ['arbalester', 8]],
    foes: [{ at: [28, 18], units: [['mangudai', 5], ['lightCavalry', 6], ['spearman', 4]] }],
    fort: [['house', 24, 14], ['house', 27, 13], ['house', 34, 13], ['house', 38, 16]],
    field: 'Reach the Pecheneg wagons',
    events: [
      {
        id: 'cumans', at: 55, speaker: 'Tugorkan',
        text: 'We are here, emperor. The Pechenegs will be looking at you. They will not be looking at us.',
        allies: [{ at: [44, 6], units: [['mangudai', 8]] }],
      },
      {
        id: 'pecheneg-wagons', at: 125, speaker: 'Chronicle',
        text: 'The Pechenegs in the southern wagons have mounted. They mean to break the ring before it shuts.',
        foes: [{ at: [10, 58], units: [['mangudai', 5], ['lightCavalry', 7]] }], strike: 'camp',
      },
    ],
    pressure: { from: 100, every: 75 },
    minutes: '2–5 min',
  },
  'alexios-04-crusaders': {
    foeCiv: 'french',
    terrain: [
      coast('east', 9), coast('north', 4), river([[1, 30], [14, 34], [22, 32]], 1), ford([12, 30], [12, 37]),
      wood(12, 14, 6, 5), wood(20, 60, 7, 5), ridge([26, 60], [30, 66]),
      resource('G', 52, 50), resource('B', 46, 54), resource('S', 40, 14),
      road([4, 44], [18, 44], [32, 40], [46, 38]),
    ],
    camp: [36, 34],
    army: [['eliteCataphract', 10], ['pikeman', 10], ['arbalester', 10]],
    base: [
      ['townCenter', 50, 34, 'home'], ['castle', 44, 26, 'stronghold'], ['barracks', 46, 46], ['archeryRange', 52, 44], ['stable', 52, 24],
      ['villager', 55, 34], ['villager', 55, 35], ['villager', 55, 36], ['villager', 55, 37], ['villager', 55, 38], ['villager', 55, 39],
    ],
    foes: [{ at: [5, 42], units: [['militia', 8], ['crossbowman', 5]] }],
    events: [
      {
        id: 'peoples-crusade', at: 80, speaker: 'Chronicle',
        text: 'A crowd that calls itself an army is coming out of the southern camps, dragging a ram it built from church doors.',
        foes: [{ at: [10, 62], units: [['militia', 10], ['spearman', 6], ['batteringRam', 2]] }], strike: 'camp',
      },
      {
        id: 'oath-taken', at: 130, speaker: 'Hugh of Vermandois',
        text: 'I have sworn, emperor, and my knights with me. Put us where you want us.',
        allies: [{ at: [30, 30], units: [['knight', 6]] }],
      },
      {
        id: 'godfrey', at: 165, speaker: 'Chronicle',
        text: 'Godfrey’s men have not sworn. They have come to the Blachernae gate in mail, on Holy Thursday, to argue about it.',
        foes: [{ at: [8, 24], units: [['chevalier', 5], ['pikeman', 6], ['crossbowman', 6], ['batteringRam', 1]] }], strike: 'camp',
      },
      {
        id: 'last-camp', at: 225, speaker: 'Chronicle',
        text: 'The last camp is moving to the boats, and the last quarrel is moving with it.',
        foes: [{ at: [5, 44], units: [['chevalier', 4], ['champion', 6], ['batteringRam', 1]] }], strike: 'camp',
      },
    ],
    pressure: { from: 25, every: 55 },
    hold: 310,
    turn: 132,
    minutes: '5–8 min',
  },
  'alexios-05-nicaea': {
    foeCiv: 'saracens',
    terrain: [
      lake(12, 24, 11, 17), river([[20, 38], [34, 42], [50, 38], [71, 42]]), ford([32, 38], [32, 45]), ford([56, 36], [56, 44]),
      wood(60, 14, 6, 7), wood(46, 62, 7, 4), ridge([62, 56], [68, 50]),
      road([22, 60], [30, 50], [32, 38], [34, 28], [34, 22]),
    ],
    camp: [20, 57],
    army: [['eliteCataphract', 8], ['pikeman', 8], ['arbalester', 10], ['trebuchet', 2]],
    detachments: [{ at: [58, 46], units: [['knight', 6], ['champion', 4]] }],
    foes: [{ at: [32, 30], units: [['mamluk', 5], ['pikeman', 7], ['crossbowman', 7]] }],
    fort: [
      ['castle', 32, 12, 'campaign-target'], ['townCenter', 40, 9], ['barracks', 42, 18], ['guardTower', 29, 22], ['guardTower', 39, 22],
    ],
    walls: { x0: 27, y0: 6, x1: 48, y1: 25, gaps: [[33, 25], [34, 25], [35, 25], [36, 25], [48, 14], [48, 15], [27, 16], [27, 17]] },
    events: [
      {
        id: 'boats', at: 90, speaker: 'Manuel Boutoumites',
        text: 'The boats are on the lake, lord, with every drum and banner we own. The city can see them from the walls.',
        allies: [{ at: [23, 44], units: [['arbalester', 6], ['trebuchet', 1]] }],
      },
      {
        id: 'kilij-arslan', at: 150, speaker: 'Chronicle',
        text: 'Kilij Arslan has come back for his capital. His horsemen are on the hills to the south-east.',
        foes: [{ at: [64, 62], units: [['mamluk', 6], ['mangudai', 6]] }], strike: near(58, 48),
      },
    ],
    pressure: { from: 230, every: 80, party: { at: [64, 28], units: [['mamluk', 5], ['mangudai', 5]] } },
    minutes: '2–5 min',
  },
  'alexios-06-philomelion': {
    foeCiv: 'saracens',
    terrain: [
      ridge([54, 18], [44, 14], [34, 18]), ridge([50, 52], [38, 56], [28, 52]), river([[22, 1], [18, 18], [23, 36], [18, 54], [22, 71]]),
      ford([18, 34], [26, 34]), ford([15, 56], [23, 56]), ground('d', 44, 34, 16, 10), wood(10, 14, 5, 7), wood(58, 60, 6, 5),
      road([64, 34], [50, 36], [36, 33], [22, 34], [10, 38]),
    ],
    camp: [58, 32],
    army: [['eliteCataphract', 8], ['pikeman', 12], ['arbalester', 10]],
    base: [
      ['villager', 64, 32], ['villager', 65, 32], ['villager', 64, 33], ['villager', 65, 33],
      ['villager', 64, 34], ['villager', 65, 34], ['villager', 64, 35], ['villager', 65, 35],
    ],
    foes: [{ at: [32, 40], units: [['mangudai', 5]] }],
    goal: area(4, 30, 13, 16),
    escort: { defs: ['villager'], need: 4, text: 'Bring at least 4 of the 8 refugees home' },
    halt: {
      at: area(40, 31, 10, 10), rest: 40,
      text: 'Halt in the basin while the last villages join the column',
      said: 'Smoke on both sides: the villages are burning their own stores and coming with us. The column waits for them, in formation, whatever it costs.',
      done: 'That is everyone who is coming. Slow march, families in the centre.',
    },
    events: [
      {
        id: 'north-ridge', enter: area(40, 22, 14, 26), speaker: 'Chronicle',
        text: 'Seljuk horse on both ridges at once. Close the column up, and keep the families in the middle.',
        foes: [
          { at: [46, 20], units: [['mangudai', 6]] },
          { at: [42, 48], units: [['lightCavalry', 8]] },
        ],
        strike: near(47, 35),
      },
      {
        id: 'river-line', enter: area(24, 24, 13, 22), speaker: 'Malik Shah',
        text: 'The old man is still marching in step. Try him once more, at the river.',
        foes: [
          { at: [10, 24], units: [['mamluk', 6]] },
          { at: [26, 46], units: [['mangudai', 6]] },
        ],
        strike: near(24, 35),
      },
    ],
    pressure: { from: 130, every: 60, strike: 'hunt', party: { at: [65, 46], units: [['lightCavalry', 6], ['mangudai', 3]] } },
    minutes: '1–4 min',
  },

  // ------------------------------------------------------------------- Saladin
  'saladin-01-egypt': {
    foeCiv: 'french',
    terrain: [
      river([[14, 1], [18, 18], [12, 36], [17, 54], [12, 71]], 3), ford([10, 20], [23, 20]), ground('.', 24, 36, 5, 26),
      wood(26, 12, 3, 6), wood(24, 58, 3, 6), ridge([52, 8], [60, 14]),
      resource('B', 24, 30), resource('G', 40, 52), resource('S', 46, 26),
      road([68, 30], [54, 34], [42, 36], [32, 38]),
    ],
    camp: [42, 34],
    army: [['eliteMamluk', 6], ['pikeman', 6], ['arbalester', 6]],
    base: [
      ['townCenter', 30, 38, 'home'], ['castle', 32, 28, 'stronghold'], ['barracks', 30, 46], ['stable', 36, 46],
      ['villager', 27, 38], ['villager', 27, 39], ['villager', 27, 40], ['villager', 27, 41], ['villager', 28, 43], ['villager', 28, 44],
    ],
    foes: [{ at: [62, 28], units: [['militia', 5], ['crossbowman', 3]] }],
    events: [
      {
        id: 'palace-guard', at: 95, speaker: 'Chronicle',
        text: 'The old caliph’s guard has risen in the southern quarter. They have a ram, and they know the streets.',
        foes: [{ at: [34, 64], units: [['spearman', 8], ['archer', 6], ['batteringRam', 1]] }], strike: 'camp',
      },
      {
        id: 'turan-shah', at: 130, speaker: 'Chronicle',
        text: 'Saladin’s brother Turan-Shah has brought his own horsemen into the city.',
        allies: [{ at: [24, 24], units: [['mamluk', 4]] }],
      },
      {
        id: 'frankish-column', at: 180, speaker: 'Chronicle',
        text: 'The Frankish column is on the eastern road, with rams. This is what they came for.',
        foes: [{ at: [64, 32], units: [['knight', 6], ['pikeman', 6], ['crossbowman', 5], ['batteringRam', 2]] }], strike: 'camp',
      },
    ],
    pressure: { from: 45, every: 60 },
    hold: 280,
    turn: 112,
    minutes: '4–8 min',
  },
  'saladin-02-damascus': {
    foeCiv: 'french',
    terrain: [
      ridge([1, 20], [14, 24], [26, 18], [36, 22]), ground('.', 56, 16, 12, 10), wood(46, 28, 6, 4), wood(66, 30, 4, 6), wood(44, 8, 4, 5),
      river([[71, 8], [58, 6], [46, 14], [40, 30], [44, 46], [71, 52]], 0), ford([40, 34], [46, 34]), ford([42, 12], [50, 12]),
      road([10, 62], [20, 50], [32, 42], [43, 34], [54, 24], [60, 16]),
    ],
    camp: [8, 58],
    army: [['eliteMamluk', 8], ['arbalester', 6]],
    foes: [{ at: [32, 34], units: [['militia', 5], ['archer', 3]] }],
    goal: area(54, 9, 14, 12),
    escort: { defs: ['eliteMamluk', 'arbalester', 'mamluk'], need: 5, text: 'Enter the city with at least 5 riders' },
    halt: {
      at: area(28, 38, 10, 9), rest: 35,
      text: 'Halt at Busra and hold the road until its lord rides in',
      said: 'The lord of Busra has sent word that he will join us, if we are still here when he has saddled his horse.',
      done: 'Busra is with us. Nobody in Damascus will want to be the last to open a gate.',
    },
    events: [
      {
        id: 'road-raiders', enter: area(18, 38, 16, 16), speaker: 'Chronicle',
        text: 'Raiders on the Damascus road. They are not the city’s men, and they do not care whose road it is.',
        foes: [
          { at: [36, 50], units: [['lightCavalry', 5]] },
          { at: [20, 32], units: [['archer', 4], ['militia', 3]] },
        ],
        strike: near(28, 44),
      },
      {
        id: 'gates-open', enter: area(38, 24, 14, 16), speaker: 'Chronicle',
        text: 'Horsemen from the city, with the gates open behind them. They ride beside Saladin, not against him.',
        allies: [{ at: [56, 26], units: [['mamluk', 4]] }],
        foes: [{ at: [60, 36], units: [['lightCavalry', 5], ['archer', 3]] }], strike: near(50, 28),
      },
    ],
    pressure: { from: 150, every: 70, strike: 'hunt', party: { at: [6, 46], units: [['lightCavalry', 5], ['militia', 4]] } },
    minutes: '1–4 min',
  },
  'saladin-03-montgisard': {
    foeCiv: 'french',
    terrain: [
      coast('north', 5), ridge([40, 28], [50, 32], [58, 28]), ridge([16, 38], [26, 42]), wood(60, 44, 4, 4), wood(32, 54, 5, 4),
      river([[1, 52], [14, 50], [26, 54], [36, 62], [40, 71]], 0), ford([14, 48], [14, 54]), ford([26, 51], [26, 57]),
      ground('d', 48, 18, 13, 6),
      road([58, 18], [46, 24], [34, 34], [28, 48], [22, 58], [12, 64]),
    ],
    camp: [56, 16],
    army: [['eliteMamluk', 6], ['arbalester', 4]],
    detachments: [
      { at: [38, 38], units: [['eliteMamluk', 4]] },
      { at: [36, 18], units: [['pikeman', 5], ['arbalester', 3]] },
    ],
    foes: [{ at: [64, 36], units: [['pikeman', 4], ['crossbowman', 3]] }],
    goal: area(4, 56, 16, 13),
    escort: { defs: ['eliteMamluk', 'arbalester', 'pikeman'], need: 6, text: 'Bring at least 6 men out of the rout' },
    halt: {
      at: area(30, 34, 10, 9), rest: 30,
      text: 'Rally at the gap in the hills until the stragglers close up',
      said: 'Turn here, only here. Every rider who reaches this gap is one who lives. Hold it until they are through.',
      done: 'No more are coming. Leave the baggage. The desert road, now.',
    },
    events: [
      {
        id: 'baldwin', at: 55, speaker: 'Chronicle',
        text: 'The leper king is in the saddle, and his knights have found the column. Do not try to form. Ride.',
        foes: [{ at: [66, 14], units: [['knight', 4]] }], strike: 'hunt',
      },
      {
        id: 'bedouin', enter: area(20, 40, 16, 14), speaker: 'Chronicle',
        text: 'Raiders are already picking over the baggage at the dry river. They will pick over us too if we stop.',
        foes: [{ at: [18, 44], units: [['lightCavalry', 5], ['archer', 3]] }], strike: near(27, 48),
      },
    ],
    pressure: { from: 115, every: 60, strike: 'hunt', party: { at: [65, 12], units: [['knight', 3], ['militia', 3]] } },
    minutes: '1–4 min',
  },
  'saladin-04-hattin': {
    foeCiv: 'french',
    terrain: [
      coast('east', 6), ridge([28, 24], [34, 20]), ridge([42, 20], [48, 25]), ground('d', 38, 34, 14, 9),
      wood(10, 14, 4, 5), wood(14, 62, 5, 3),
      road([4, 40], [20, 38], [38, 34], [52, 40], [62, 44]),
    ],
    camp: [52, 48],
    army: [['eliteMamluk', 12], ['pikeman', 8], ['arbalester', 10]],
    detachments: [{ at: [34, 58], units: [['mangudai', 6]] }],
    foes: [
      { at: [34, 30], units: [['chevalier', 5], ['pikeman', 8]] },
      { at: [26, 34], units: [['crossbowman', 7], ['militia', 6]] },
    ],
    field: 'Take the ground where the king’s tent stood',
    events: [
      {
        id: 'grass-fire', at: 75, speaker: 'Taqi al-Din',
        text: 'The grass is burning and the wind is ours. My riders are round the northern horn. There is no water that way for them.',
        allies: [{ at: [40, 8], units: [['mamluk', 6]] }],
      },
      {
        id: 'raymond', at: 115, speaker: 'Chronicle',
        text: 'Raymond of Tripoli charges for the lake with everything that still has a horse under it.',
        foes: [{ at: [18, 30], units: [['chevalier', 8]] }], strike: near(56, 44),
      },
      {
        id: 'true-cross', at: 160, speaker: 'al-Afdal',
        text: 'They are coming again, father, from the king’s tent. They will not stop while that tent is standing.',
        foes: [{ at: [36, 24], units: [['chevalier', 5], ['champion', 6], ['crossbowman', 4]] }], strike: 'camp',
      },
    ],
    pressure: { from: 60, every: 70 },
    minutes: '3–7 min',
  },
  'saladin-05-jerusalem': {
    foeCiv: 'french',
    terrain: [
      ridge([6, 30], [16, 34], [18, 44]), ridge([52, 34], [58, 42], [56, 54]), river([[54, 1], [58, 14], [56, 28]], 0), ford([54, 16], [60, 16]),
      wood(62, 24, 4, 7), wood(30, 62, 6, 3), wood(8, 12, 5, 5),
      road([36, 66], [38, 50], [36, 36], [36, 24], [34, 12]),
    ],
    camp: [34, 55],
    army: [['eliteMamluk', 12], ['pikeman', 12], ['arbalester', 12], ['mangonel', 2]],
    foes: [{ at: [32, 32], units: [['pikeman', 8], ['crossbowman', 7], ['champion', 5]] }],
    fort: [['guardTower', 28, 21], ['guardTower', 44, 21], ['monastery', 35, 12], ['house', 28, 12], ['house', 44, 12], ['house', 42, 17]],
    walls: { x0: 24, y0: 8, x1: 49, y1: 24, gaps: [[35, 24], [36, 24], [37, 24], [38, 24], [24, 15], [24, 16], [49, 15], [49, 16]] },
    field: 'Bring the army up before the northern gate',
    events: [
      {
        id: 'balian-knights', at: 90, speaker: 'Balian of Ibelin',
        text: 'I have knighted every boy over sixteen in the city. You will have to go through them to reach the wall.',
        foes: [{ at: [52, 17], units: [['knight', 8], ['militia', 6]] }], strike: 'camp',
      },
      {
        id: 'northern-camp', at: 125, speaker: 'Chronicle',
        text: 'The sultan’s engineers have moved to the north side, where the wall was breached in 1099. Their escort joins the field.',
        allies: [{ at: [8, 24], units: [['mamluk', 6]] }],
      },
      {
        id: 'last-sortie', at: 165, speaker: 'Chronicle',
        text: 'A last sortie comes down from the western gate, with every crossbow that can be carried.',
        foes: [{ at: [18, 14], units: [['knight', 6], ['crossbowman', 8], ['champion', 6]] }], strike: 'camp',
      },
    ],
    pressure: { from: 60, every: 70 },
    minutes: '3–7 min',
  },
  'saladin-06-jaffa': {
    terrain: [
      coast('west', 8), river([[12, 22], [26, 26], [40, 22], [56, 26], [71, 22]]), ford([20, 21], [20, 29]), ford([48, 20], [48, 28]),
      wood(34, 10, 7, 4), wood(62, 58, 5, 6), ridge([26, 56], [34, 60]), ground('.', 50, 44, 10, 7),
      resource('G', 60, 48), resource('B', 58, 34), resource('S', 40, 58),
      road([14, 66], [18, 50], [20, 34], [20, 12]), road([20, 42], [34, 44], [48, 44]),
    ],
    camp: [34, 40],
    army: [['eliteMamluk', 10], ['pikeman', 10], ['arbalester', 10]],
    base: [
      ['townCenter', 48, 42, 'home'], ['castle', 42, 32, 'stronghold'], ['barracks', 44, 50], ['archeryRange', 50, 50], ['stable', 52, 34],
      ['villager', 53, 42], ['villager', 53, 43], ['villager', 53, 44], ['villager', 53, 45], ['villager', 53, 46], ['villager', 54, 47],
    ],
    foes: [{ at: [17, 10], units: [['champion', 8], ['crossbowman', 7], ['pikeman', 6]] }],
    events: [
      {
        id: 'landing', at: 85, speaker: 'Chronicle',
        text: 'Galleys on the beach at Jaffa, and the English king in the water to his waist with an axe in his hand.',
        foes: [{ at: [13, 48], units: [['champion', 8], ['crossbowman', 5], ['batteringRam', 1]] }], strike: 'camp',
      },
      {
        id: 'al-adil', at: 135, speaker: 'al-Adil',
        text: 'Brother, I have the men from Egypt with me. The envoys can wait an hour.',
        allies: [{ at: [62, 62], units: [['mamluk', 8]] }],
      },
      {
        id: 'heavy-column', at: 170, speaker: 'Chronicle',
        text: 'The heavy column turns inland, foot on the outside, horse within, exactly as it marched at Arsuf.',
        foes: [{ at: [18, 32], units: [['knight', 6], ['champion', 7], ['longbowman', 6], ['batteringRam', 1]] }], strike: 'camp',
      },
      {
        id: 'last-push', at: 235, speaker: 'Chronicle',
        text: 'Richard tries the northern road one last time, while his envoys are already riding to your tent.',
        foes: [{ at: [44, 10], units: [['knight', 7], ['longbowman', 6], ['pikeman', 6], ['batteringRam', 1]] }], strike: 'camp',
      },
    ],
    pressure: { from: 25, every: 50 },
    hold: 320,
    minutes: '5–8 min',
  },
};

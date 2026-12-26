# Changelog

Notable player-facing and contributor-facing changes are recorded here. StoneSiege is still in alpha, so save compatibility and balance may change between builds.

## Unreleased

## 0.1.3 — 2026-12-26

### Added

- **Thirty-six campaign chapters with their own battlefields.** The Henry V, Hardrada, Joan of Arc,
  Chinggis Khan, Alexios, and Saladin chapters used to share a handful of maps and armies. Each now
  has its own ground, starting force, and mid-mission turn drawn from its story. Journeys meet
  ambushes on the road, field battles end by taking the enemy's ground, and holding a camp needs
  you to defend it: leaving the game alone no longer wins.
- **Learn to play.** New players are offered the first Wallace chapter as the main title action.
  Practice starts on Beginner until the first win, and a finished practice match offers Play again
  and, after a defeat, an easier opponent.
- **How to control**, in Help and in the pause menu, lists the touch gestures or the mouse and
  keyboard controls for the device in use. Two one-time tips point out idle villagers and box
  selection when they first matter. Help now pauses the match.
- Touch: a ring and a light vibration show when a hold has registered, holding the soldier badge
  selects the whole army, holding a button explains it, and ×5 queues five units per tap. Buttons are
  at least 44 px, the text is larger, and the minimap is smaller in landscape and can be dragged.
- Desktop: Shift adds to the selection, Ctrl+1 to 4 saves a group and 1 to 4 selects it, `.` finds
  the next idle villager, `H` goes to the Town Center, and edge scrolling can be turned off. The
  command that used the letter H now uses N.
- Campaign heroes now stand out from the troops around them. William Wallace and every
  other named hero wear their own colour, draw noticeably larger, and carry their own
  star marker — one on the ground at their feet, one floating above them — plus a pip
  on the minimap, so the one unit a chapter can be lost with is findable at a glance.
  Player colours are unchanged, so a hero still shows whose side he is on.
- **Campaign prologues and epilogues.** Every campaign now opens on an artwork page explaining
  the situation the chapters are about — for William Wallace, what Edward I had already done to
  Scotland by 1297 — shown the first time the campaign is opened and re-readable from the chapter
  list at any time. Finishing the last chapter of a campaign opens its closing page instead of
  dropping you back on a list of completed chapters.
- **Chapter aftermath pages.** Winning a campaign chapter now shows what the victory actually
  changed — historically, not just numerically — before the statistics panel. Where a mission
  compresses or dramatizes the record, the page says so.
- **Difficulty ratings.** Every chapter carries a 1–5 rating with a rank name and a line saying
  what makes it hard. Ratings appear on campaign cards, on every chapter row (including locked
  ones), and on the briefing. A campaign's own rating is derived from its chapters.
- **Briefings that introduce the people in them.** Each chapter briefing now opens with what is
  at stake if it is lost, and lists who you are fighting with and against, so the names in the
  dialogue mean something the first time they are spoken.
- Spoken campaign narration: the dialogue banner in campaign chapters is now read aloud, in the
  English (UK) **Martha** voice where the device has her and the best English voice installed
  otherwise. Lines are read in phrases with silence held between them rather than at a forced low
  pitch, which is what made earlier builds sound synthetic, and the narrator and each named
  character stay apart by ear. The banner waits for the voice to finish the sentence before moving
  on, and a tap dismisses the line and the voice together. Narration stops with the match —
  pausing, backgrounding the app, or finishing a chapter silences it.
- Recorded campaign voice-over. Spoken dialogue plays from audio committed under
  `apps/web/public/assets/vo/`, so every device hears the same performance instead of whatever
  voice it happens to have installed. Anything without a recording — dialogue written since the
  last render, or a device that could not fetch the manifest — is still read by the device's
  synthesizer, line by line, so nothing goes silent. `npm run vo:render` regenerates the audio on
  macOS; `npm run vo:render -- --list` reviews the lines anywhere.
- A **Narration** volume slider and a **Campaign narration** switch in Settings, with a hint
  naming the Martha voice the campaign is written for. Narration uses the voices already installed
  on the device — no download is required, and nothing is spoken when the switch is off, the volume
  is zero, the game is paused or in the background, or the device has no speech support.

### Changed

- The web game can be installed on a computer or tablet from the browser's Install option, with its
  own window and icon. App icons on Android are smoother.
- Fields, dirt, sand and snow now meet grass along worn, wandering edges, where whole patches
  used to end in a ruler-straight line.
- Soldiers and villagers wear their owner's colour as clothing: tunics, hoods, habits, coats and kilts
  take the dye, with folds and shadows, in place of a flat ribbon across the chest.
- Campaign heroes keep natural faces, leather and horses. Their own colour now sits on their mail and
  cloth and no longer washes over the whole figure.
- Water moves: ripples and glints drift across rivers, foam washes along the bank and the ground beside
  it is damp. The ruled dashes that repeated across every river are gone.
- Zooming follows your fingers and stays where you leave it. The wheel, keys and buttons glide between
  levels, with a new one between the two widest views.
- Soldiers, horses and siege engines step in time with the ground they cover, and a unit held up in a
  crowd stands still instead of marching on the spot.
- The battlefield no longer looks like one repeated tile. Ground variants are scattered properly
  instead of repeating every four tiles, meadows shift between lush and sun-bleached, water darkens
  away from the bank, and tufts, flowers and stones grow in the open country between roads.
- Units, animals, trees, resources and buildings now cast soft shadows, so they stand on the ground
  instead of floating over it.
- The edge of the fog of war is a soft curve instead of a staircase of tiles.
- You can tell whose everything is. Buildings fly their owner's banner and stand on a kerb in the
  owner's colour, stone walls carry shields, and every soldier stands on a disc of that colour.
  Buildings you remember under the fog keep their colours too.
- Blows land. Infantry and cavalry lunge into their target with a visible cut, siege engines kick
  back when they shoot, arrows and stones are larger with a trail and a shadow on the ground, and
  taking a hit warms a building's colours instead of painting it solid red.
- Damaged buildings smoke, then burn, and collapse in a cloud of dust.
- Gameplay statistics now go to StoneSiege's own aggregate reporting service instead of Google
  Analytics. Events use one session-scoped random ID and a separate per-match join ID, with no
  cookie, account, advertising identifier, or persistent person/device identifier. Turning off
  **Share anonymous gameplay stats** stops all gameplay analytics requests.
- Updated the public privacy and store disclosures for the first-party service, its two-year raw
  event retention, and its Hetzner/MongoDB Atlas infrastructure. The service stores no IP address.
- Roads look their age, and behave like roads. A road is now a ribbon of worn earth laid
  over the ground rather than a row of tile-shaped patches: it has a crown polished pale by
  traffic, two cart ruts that wander and break, damp shoulders, weeds, and a frayed edge that
  narrows and widens along its length. Its centre line meanders from tile to tile, turns are
  drawn as curves, and a road authored as a curve reads as one continuous diagonal instead of
  a staircase — no more right-angle corners. Roads wider than one tile merge into a single
  band. Road earth is a step darker than sand, so a road running down to a river no longer
  merges into the bank. Every other terrain border wanders too: the baked edge fringes follow
  a noise-broken boundary with scattered outliers instead of a straight three-band ramp, with
  two variants per pair and edge picked by tile. No more machine-cut terrain edges.
- River crossings are visible as crossings. A shallows band that spans a channel now draws as
  a ford — a gravel causeway lying under shin-deep water, with stepping stones standing out of
  it — so a player following a road to the water can see where the army wades across. Deep
  water is unchanged, and nothing about movement, pathing, or the minimap changes.
- Every campaign road is laid on a curve. The Wallace chapters' roads — Lanark's two streets,
  the Perth road to the Tay ford, the Tyne valley's bridge approaches and the Newcastle relief
  road, the Falkirk approaches, the Forest roads to the Clyde — now wander to where they are
  going instead of running in straight legs that meet at right angles. Bridges and causeways
  keep their authored straight spans, roads still reach every place they reached before, and
  no tile's passability changes.
- The historical battlefield map (every generated legendary chapter) has a road that curves
  from the camp to the ford and on to the objective, instead of straight runs meeting at right
  angles — and it no longer runs down the middle of the river. The route through the channel is
  water the whole way, and the road stops at one bank and resumes on the other. Every tile
  carries exactly the same traffic as before.
- Every chapter in every campaign now carries story while it is being played, not only an opening
  and a closing line. The twelve William Wallace chapters gained 57 new spoken beats; the six
  legendary campaigns gained 72, and their missions are no longer narrated end to end by a single
  "Chronicle" voice — Henry, Joan, Charles VII, Temüjin, Bohemond, Richard the Lionheart and the
  rest speak for themselves.
- Chapter briefings state what is lost if the chapter fails, rather than repeating the line that
  sets the scene.
- Battles can be read by ear. Every blow used to play the same steel clash, so a battering ram
  pounding a Town Center sounded exactly like two swordsmen trading hits, and arrows and boulders
  landed in silence. Now the sound is the weapon plus what it lands on: a ram booms into a gate
  and crushes when it catches a body, swords clash on armor but chop into timber, pikes thrust
  and knock, cavalry sabres carry the weight of the horse, villagers strike with tools and wolves
  bite. Arrows thud into flesh and thunk into wood, crossbow bolts punch, and mangonel and
  trebuchet stones crush bodies or shatter masonry. Siege carries further than hand weapons, so a
  ram working on your walls is audible before it is on screen — and a trebuchet no longer looses
  its stone with the twang of a bow.
- Orders now land visibly on the thing you aimed them at, instead of only in the corner toast.
  Sending a villager to finish an unfinished house pulses that house's outline twice, and the
  site keeps an amber ring for the whole job — so the walk over no longer looks like a command
  that was dropped. The same pulse confirms gather, repair, garrison, convert and heal orders;
  attack orders pulse red. The pulse follows a target only while you can still see it, so
  ordering an attack on a fleeing enemy never traces its path through the fog. The undo toast
  names the building too: **Building House** and **Repairing Barracks** instead of a bare
  *Build* / *Repair*.
- Soldiers answer a tower together. A man shot while standing with his squad used to charge
  the tower alone while everyone beside him watched; now whatever struck him pulls in the
  troops inside their guard circle, and they set off with him instead of trickling in one at a
  time. Ordering an assault on a building still sends exactly the units you sent — nobody
  parked nearby gets dragged along.

### Fixed

- The iPhone and Android apps now send the anonymous gameplay statistics described in Settings. The
  release build never included the service's address, so only the web version reported.
- A practice match saved in an earlier version now continues where you left it, with the same units,
  buildings and stockpiles. A campaign chapter that has changed since your save offers to start again,
  and the chapters you have finished still count.
- Computer opponents finish the matches they are winning. At every difficulty a bot could march its
  whole army to your last Town Center and then stand beside it for the rest of the game, because
  it was chasing villagers who had taken shelter inside and had never noticed the building itself.
  It now sees a building from any side, forgets people it can no longer reach, keeps up a siege
  that is making headway, gathers a bigger army after a failed assault, and leaves room for
  battering rams.
- Computer opponents save the wood for the buildings their next age requires, and send farmers to the
  forest when food piles up. Hard, Expert and Hardcore train more villagers before the Castle Age.
- Beginner and Easy spend what they gather. Their opening attacks stay small and leave you
  time to settle in, but if a match runs past about twenty minutes their army slowly grows, so a player who
  never fights back will eventually lose.
- A failed raid in William Wallace's seventh chapter no longer brings every garrison in the county down
  on your winter camp. The men of Hexham and Corbridge's archers wait for the next chapter.
- Unexplored land and the void beyond the map look the same, without a green line along the border.
- **The first campaign chapters no longer end in half a minute.** Several opening chapters were
  lost in twenty to thirty seconds if you selected everyone and attacked. Early enemy lines are
  now smaller and arrive later, and in the first three chapters of each campaign (the first four
  for William Wallace) a hero who falls is carried back wounded once. A second fall still loses
  the chapter, and last stands still end with the hero.
- **Every chapter can now be won and lost.** Last stands no longer run on forever after you beat
  the attackers, Wallace's camp chapters can be lost, and walking straight to the ford in the
  first chapter also completes the shepherd's clearing.
- Chapter cards now show times taken from complete playthroughs instead of guesses. Many are a few
  minutes long, and a few of Wallace's economy chapters are longer than the card used to say.
- Villagers who begin a chapter standing in their fields or beside the trees now start working at
  once. In four Wallace chapters they stood idle until told.
- Computer soldiers who reach their base while you are already attacking it now join the defence.
  They used to stand still until you changed who was in front.
- Clicking a unit on its body or head selects that unit, not the building behind it.
- The arrow to an off-screen objective stands beside the selection and objectives panels, never on or
  under them.
- On a portrait phone the clock, help and pause buttons stay together at the right of the top bar.
- The end-of-match summary no longer counts sheep as units lost, slain or standing.
- The current objective is shown once; the open list no longer repeats it over the battlefield.
- Roads stay unbroken where they leave dirt for grass; a green outline used to cross them.
- Matches no longer hitch four times a second: redrawing the minimap took longer than a whole frame.
- Raiders, crossbowmen, housecarls, mangudai and fading bodies wear their owner's colour instead of
  showing patches of magenta.
- Farm fields fill the whole plot they occupy, and a freshly sown or exhausted field no longer looks
  ripe.
- Objectives that count enemies down say how many are left instead of "Units 0/0".
- A large army sets off together. On big maps the last soldiers of a sixty-strong formation used to
  stand still for more than three seconds after the order.
- Crossbowmen, monks, archers and other troops no longer lose the top of their heads in some
  directions, soldiers stay the same size when they stop or strike, and a falling body or a raised
  weapon is no longer cut off at the edge of its picture.
- Leaving a match no longer costs it: **Save & exit** is the main way out of the pause menu and only
  leaves once the save is stored, with Resign beside it. A failed autosave, or an older save removed
  to make room, is now announced, and a save that cannot be stored no longer deletes other matches.
- Android and browser Back undo the topmost thing first (Help, building placement, an armed order,
  the pause menu) and otherwise pause, instead of jumping out of what you were doing. Esc resumes a
  paused match.
- Sound comes back after a phone call or app switch on iOS.
- The end screen keeps its buttons in view on phones while the statistics scroll.
- Undo stays up for five seconds and other notices no longer replace it. Notices use unit and
  building names instead of internal ids.
- One trackpad swipe zooms one level instead of all of them, sideways scrolling no longer zooms, and
  the map stops scrolling when the pointer leaves the window or the match is paused.
- Browser shortcuts such as Cmd+S no longer move the map, and a slow mouse click is no longer taken
  for a long press.
- Menus, loading screens and the HUD keep clear of notches and rounded corners.
- Villagers no longer drop their job and stand idle when they cannot get to a resource. In a crowd
  at a forest edge they wait a moment, then take the next tree they can reach, and they only give
  up when nothing similar is reachable nearby.
- Villagers who finish a lumber camp, mill, or mining camp start on the nearest matching resource.
  A group sent to one farm spreads out over the free farms around it. Placing a building where a
  villager is working moves them aside without making them forget the job.
- A rally point on a resource that has run out sends new villagers to the next one nearby, and a
  rally on a farm that already has a farmer sends them to a free farm. Soldiers rallied to a
  resource simply walk there.
- Rally points set on open ground work again. The game confirmed them but never applied them.
- Villagers who run into a Town Center or tower during a raid come back out by themselves about nine
  seconds after the last enemy leaves, and go back to their old job or similar work close to it.
  Villagers you garrison yourself, or call in with the Town Bell, still wait for your order.
- One enemy scout no longer sends the whole village into hiding. Only the villager it hits runs, and
  the general alarm needs at least two enemy soldiers nearby. Villagers who find the shelter full
  return to work instead of forgetting their job.
- Sending villagers to a resource you remember under the fog works even if it has been used up since.
  They walk there and take the next one of the same kind close by, or stop at the spot if there is
  none. Before, they ignored the order. Rally points on remembered resources behave the same way.

- Militia, men-at-arms, longswordsmen, champions, and the campaign heroes drawn as champions now
  walk instead of gliding backwards. Their authored movement sheet held one standing pose in every
  cell, so once the sheet's sideways drift was corrected there was no gait left in it: the legs
  were frozen and the little motion that remained ran the wrong way. The build now gives that
  family a real cycle — the planted foot stays put on the ground while the body passes over it,
  and the trailing foot lifts and swings through.
- The procedural fallback rig, used when the HD art is unavailable, walked backwards in every
  direction: its planted foot travelled with the unit instead of against it, and the rear-facing
  cycle read its foot heights from the front-facing table.

- Fighting, falling buildings, corpses and work under the fog of war can no longer be seen or heard,
  so hidden enemies do not give themselves away.
- Moving the view across a large map no longer stutters or keeps piling up memory. The ground is
  prepared a little at a time, just ahead of the camera, and a match now loads only the artwork of
  the units and buildings that are in it.
- A saved match no longer disappears when only its record of last-seen resources is damaged. The match
  loads and the record is rebuilt.
- The minimap no longer rebuilds what you know about every tree and mine several times a second, which
  wasted battery on phones. Forests now have their own colour on it.
- Anonymous gameplay counts survive a dropped connection: unsent events wait in memory and go out when
  the device is back online. Nothing new is stored on the device, and turning them off still discards
  everything.
- Frame rate no longer degrades as your army grows. The renderer used to compare every object on
  the map against every visible soldier each frame, so the game ran smoothly with a scouting
  party and began to stutter at around twenty troops. Per-frame renderer cost on a walked
  120x120 map dropped from ~13 ms to under 2 ms, and it no longer rises with army size. Tapping
  to select is faster for the same reason.
- Siege engines and soldiers now roll right up against the building they are attacking. They
  used to stop wherever the approach walk ended — up to a tile of open ground short of the wall,
  worst on the diagonal — and swing at nothing.
- One attack animation per attack. Every unit looped its half-second swing continuously, so a
  Battering Ram flailed ten times for each blow it actually landed and read as if it barely
  scratched a house. It now winds up, slams once, and holds its ready pose until the next hit
  (its damage is unchanged: 152 to a house, four hits to bring one down).

## 0.1.2 — 2026-08-20

### Added

- Anonymous gameplay statistics so the game can be improved with evidence instead of guesswork:
  app launches, menu screens visited, and matches started, resumed, and finished with their
  outcome, duration, and setup.
- A **Share anonymous gameplay stats** switch in Settings, on by default. Turning it off stops the
  analytics script from ever loading.

### Changed

- Reporting is cookieless: no cookie, no advertising identifier, and no persistent identifier. The
  client id is a random value held in session storage and discarded when the app closes, so it
  never follows anyone between visits. Google Signals and ad personalization are disabled, and the
  game stays fully playable offline and with reporting switched off.
- Corrected the store listing, store privacy declarations, iOS privacy manifest, and project
  documentation, all of which previously stated that the game contained no analytics.
- Kept the in-match HUD and overlays inside device safe areas without shrinking the battlefield.
- Refreshed public project, contribution, release-status, and roadmap documentation.
- Added automated Developer Certificate of Origin checks for pull requests.
- Added a lightweight sparse-checkout path for web contributors.
- Removed a generated QA bundle from version control.

## 0.1.1 — 2026-08-18

### Added

- Seven historically distinct civilizations with unique bonuses, rosters, Castle units, and technologies.
- Seven historical campaigns containing 48 focused chapters, including William Wallace's complete twelve-chapter arc.
- Seven AI difficulty levels from Beginner through Hardcore.
- Connected rivers and cliffs, functional friendly-only gates, expanded fortifications, and upgraded unit, building, construction, and animation art.
- Adjustable HUD scale, clearer touch command help, improved mobile selection and rally-point controls, and pause-menu save controls.
- Automated Android and iOS build, validation, metadata, and internal-testing upload workflows.

### Release status

- Browser: public alpha at [play.stonesiegegame.com](https://play.stonesiegegame.com).
- Android: version 0.1.1, build 6 for internal testing.
- iOS: version 0.1.1, build 5 for internal testing.

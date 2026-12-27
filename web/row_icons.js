/* Icons for the rows of the trainer: the first rule that fits the label wins, so the narrow ones come first. The names are
 * those of data/phosphor.json, which tools/pick_icons.py fills from the rules here. */
const ROW_ICONS = [
  /* whole pages first, as they have the broadest words */
  [/^self menu/, 'user'],
  [/^stats menu/, 'chartbar'],
  [/^wanted level menu|^police status/, 'siren'],
  [/^vehicle menu|^game ready vehicles/, 'car'],
  [/^teleport menu/, 'mappin'],
  [/^weapon menu|^weapon editor/, 'crosshair'],
  [/^world menu/, 'globehemispherewest'],
  [/^object spooner/, 'cube'],
  [/^bodyguard menu|^manage guards/, 'shieldcheckered'],
  [/^animations?( menu)?$|^clips$|^things to do/, 'personarmsspread'],
  [/particle|\bfx\b|^effects menu|^screen effects|^all screen effects/, 'sparkle'],
  [/^misc menu/, 'dotsthreecircle'],
  [/^settings menu|^inspector/, 'gear'],
  [/^about$|^openleonida|^build id|^base$|^game$|^license$/, 'info'],

  [/firework/, 'confetti'],
  [/^(delete|remove|clear)\b(?!.*(cash|bank|tracker|wanted|marks))|^send away|^clear area/, 'trash'],
  [/^undo|back to my|return to my|^reset|^teleport back|^restore/, 'arrowcounterclockwise'],
  [/favourite/, 'heartstraight'],
  [/^name this|write my own|plate text|random plate/, 'pencilsimple'],
  [/^save\b|^slot$|^in this slot|garage (slot|bank)|saved outfit|^wear saved|^saved locations/, 'floppydisk'],
  [/^random|^any kind|shuffle/, 'shuffle'],
  [/hotkey|^d-pad|^(cross|circle|square|triangle)$|open menu:|hold square|qte/, 'gamecontroller'],

  [/jason|lucia|^relationship/, 'usersthree'],
  [/^lock (cash|bank)/, 'lock'],
  [/bank/, 'bank'],
  [/cash|money/, 'money'],

  [/star|wanted level/, 'star'],
  [/never wanted|incognito/, 'detective'],
  [/tracker/, 'gpsslash'],
  [/police on map|marks|reveal the whole map|^map menu|minimap|map locations|name of each area|on the map$/, 'maptrifold'],
  [/police|crimes/, 'policecar'],

  [/repair|^fix |engine sound|keep engine|kill engine/, 'engine'],
  [/fuel|fill it up/, 'gaspump'],
  [/wash|dirt|clean (player|picture)|auto-clean|sweat/, 'drop'],
  [/customi[sz]e|max performance|max out|^handling$|copied handling|vehicle's handling/, 'wrench'],
  [/^paint|^colours?$|^finish$|garage paints|own colours|rainbow|colours & fonts|colour$|^theme|^tint/, 'palette'],
  [/\bstance|\bwheel(s| (size|width|trail))|\brim |tyre|camber|track width|ride height/, 'tire'],
  [/vehicle controls|^driving$|steering|chauffeur|drive me|driving style/, 'steeringwheel'],
  [/seat|passengers|who rides|spawn inside|put guards/, 'seat'],
  [/speed cap|speedometer|top speed|speed limiter|nitro|boost|engine power|r2 boost/, 'speedometer'],
  [/drift|^mass$|slide grip|^grip|brake/, 'tire'],
  [/\btowing|trailer/, 'trucktrailer'],
  [/open doors|door|master key|steal locked/, 'door'],
  [/window/, 'squaresplitvertical'],
  [/^lights$|indicators|neon/, 'headlights'],
  [/^alarm|siren/, 'siren'],
  [/garage|personal vehicle|parked car/, 'garage'],
  [/helicopter|aircraft/, 'airplanetilt'],
  [/\bufo\b/, 'flyingsaucer'],
  [/traffic|convoy|near(by|est) (empty )?car|nearest vehicle|vehicles?\b|\bcars?\b/, 'car'],

  [/god mode|invincible|protection|bulletproof|never lose|hurt protected/, 'shieldcheck'],
  [/forcefield|force field|armour/, 'shield'],
  [/health|full heal|^revive/, 'heartbeat'],
  [/stamina|focus|hulk|super punch|punch|melee|shove|fight|takedown|knockout|slap|grab$/, 'handfist'],
  [/breath|water|swim|waves/, 'waves'],
  [/consumable|hunger|hungry|thirst|eat and|food|drink/, 'forkknife'],
  [/suicide|zombie|massacre|kill|dead|death|wounds|blood/, 'skull'],
  [/invisible|invisibility|stealth|see-through|ghost/, 'ghost'],
  [/ragdoll|trip up/, 'personsimplethrow'],
  [/\brun\b|movement|chase/, 'personsimplerun'],
  [/noise|mute|sound|volume/, 'speakerhigh'],
  [/super jump|jump|bounc/, 'arrowfatlinesup'],
  [/parachute|sky drop|wingsuit/, 'parachute'],
  [/jetpack|superman|fly|flight|in the air|teleport up|to space|air dash|launch|altitude/, 'rocketlaunch'],
  [/no clip|walk through walls|thin body/, 'wall'],
  [/abilities|powers/, 'lightning'],
  [/possess|clone|copy|companion|model|look per guard/, 'usersthree'],
  [/\bpet\b|animal/, 'pawprint'],
  [/\bhair|beard/, 'hairdryer'],
  [/hats|masks|header picture/, 'baseballcap'],
  [/shoes/, 'sneaker'],
  [/bottoms|dresses/, 'pants'],
  [/accessories/, 'watch'],
  [/tattoo/, 'needle'],
  [/face|^walk$/, 'smiley'],
  [/wardrobe|outfit|clothes|^tops|take off/, 'tshirt'],
  [/crouch|upright|animation|stunt/, 'personarmsspread'],
  [/^walk|follow me|formation|spacing/, 'personsimplewalk'],

  [/\bcarpet/, 'flyingsaucer'],
  [/waypoint/, 'navigationarrow'],
  [/objective|missions?$/, 'flag'],
  [/strip club|nightclub/, 'martini'],
  [/inside buildings|places/, 'buildings'],
  [/secrets|hidden maps/, 'treasurechest'],
  [/teleport|position/, 'mappin'],

  [/silent|aim|crosshair|triggerbot|laser|target|recoil|sway|lock on|assist/, 'crosshair'],
  [/ammo|bullets|reload|clip|magazine|rapid fire/, 'stackplus'],
  [/explo|bomb|rocket|nuke|airstrike|bullet type/, 'bomb'],
  [/^(?!hold).*(\bfire\b|flame|burn)/, 'fire'],
  [/magnet|gravity|psychokinesis|black hole|grab reach|pull/, 'magnet'],
  [/weapon|gun|loadout|inventory/, 'crosshairsimple'],

  [/hurricane|tornado/, 'hurricane'],
  [/thunder|lightning|emp mode|storm/, 'cloudlightning'],
  [/meteor/, 'meteor'],
  [/drizzle|shower|^rain|raining|wet/, 'cloudrain'],
  [/snow/, 'snowflake'],
  [/fog|mist|haze/, 'cloudfog'],
  [/wind|sandstorm/, 'wind'],
  [/cloud|overcast/, 'cloud'],
  [/weather/, 'cloudsun'],
  [/sunny|^clear$|morning|noon|dawn|sunset|exposure|lens flare|bloom|sky/, 'sun'],
  [/midnight|^night 22|night vision/, 'moon'],
  [/\btime|hour|minute|clock|slow|\bevery\b/, 'clock'],
  [/bodyguard/, 'shieldcheckered'],
  [/chaos|crazy|\bfun\b/, 'confetti'],
  [/drunk/, 'beerbottle'],
  [/ped|people|streets|town|fans/, 'users'],
  [/freeze|hold /, 'pausecircle'],

  [/radio|station|music|song|artist/, 'radio'],
  [/camera|cam\b|cam |field of view|first person|view/, 'videocamera'],
  [/hud|overlay|esp|skeleton|boxes|what to draw|look at|show /, 'eye'],
  [/temperature/, 'thermometer'],
  [/fan speed/, 'fan'],
  [/fps|\bframe\b/, 'gauge'],
  [/font/, 'textaa'],
  [/layout|menu (style|scale|width)|anchor|offset|scroll bar|footer|icons on/, 'layout'],
  [/quick wheel/, 'circlenotch'],
  [/search/, 'magnifyingglass'],
  [/blackout/, 'lightbulb'],
  [/^stop|pause/, 'pausecircle'],
  [/loop|repeat/, 'repeat'],
  [/disable all/, 'prohibit'],
  [/active mods/, 'listchecks'],
  [/gloss|metallic|matte|satin|chrome/, 'paintroller'],
  [/object/, 'cube'],
  [/attack|guard/, 'shieldcheckered'],
  [/contrast|saturation|gamma|highlights|shadows|sharpness|grain|vignette|opacity|chromatic|strength/, 'circlehalf'],
  [/distance|closer|radius|range|reach|height|size|scale/, 'ruler'],
];
/* prettier-ignore */
const PAINT = {
  red: '#d32f2f', orange: '#ef6c00', yellow: '#f9d423', lime: '#a4d82a', green: '#2e9e44', turquoise: '#1fb8a6',
  cyan: '#22c3dd', 'sky blue': '#6fb9ee', blue: '#2a5bd7', purple: '#7d3cc8', magenta: '#d42ab6', 'hot pink': '#ff4f9e',
  black: '#111', 'dark grey': '#444', grey: '#888', silver: '#c0c4c8', white: '#fff', cream: '#f3e9c8',
  beige: '#d8c3a0', brown: '#6d4326', bronze: '#a4703a', gold: '#d4a72c', 'dark red': '#7c1518',
  'dark purple': '#42206b', 'navy blue': '#16264f', 'dark green': '#174a26', olive: '#6b6f2a',
};
/* The kinds of weapons and vehicles to choose from. Some of these are icons of the map. */
const KINDS = [
  [/^(pistols|revolvers|submachine guns|shotguns|(assault|tactical|sniper) rifles|machine guns|launchers)$/, 'gun'],
  [/^thrown$/, 'bomb'],
  [/^(melee|sports)$/, 'handfist'],
  [/^tools$/, 'wrench'],
  [/^(super|sports) cars$|^muscle and|^(coupes|sedans|compacts|suvs|pickups|off-road|vans)$/, 'car'],
  [/^(motorcycles|bicycles)$/, 'bike'],
  [/^(trucks|trailers|service)$/, 'trucktrailer'],
  [/^emergency$/, 'siren'],
  [/^military$/, 'shieldcheckered'],
  [/^boats$/, 'boat'],
  [/^helicopters$/, 'heli'],
  [/^planes$/, 'plane'],
  [/^trains$/, 'bus'],
  [/^animals: /, 'pawprint'],
  [/^(main|story) characters$|^police & uniformed|^emergency services$|^gangs$|^workers: |^beach & tourists$/, 'user'],
  [/^pedestrians: |^missions: |^compounds & |^events: |^explorables & |^arcade games$|^favourite models$/, 'user'],
];
const kindIcon = (label) => KINDS.find(([words]) => words.test(label.replace(/ \(\d+\)$/, '')))?.[1];
const ruleIcon = (label) => ROW_ICONS.find(([words]) => words.test(label))?.[1];
/* A row without a rule gets the icon of its page. */
function rowIcon(label, title, isThing) {
  const low = plain(label).toLowerCase().trim();
  const paint = PAINT[low];
  const e = document.createElement('span');
  e.className = 'ic';
  e.setAttribute('aria-hidden', 'true');
  if (paint) {
    e.innerHTML = '<i class="paint"></i>';
    e.firstChild.style.background = paint;
  } else {
    const above = plain(title || '').toLowerCase().trim();
    /* the name of a car or a weapon says nothing about its icon */
    const own = isThing ? '' : kindIcon(low) || ruleIcon(low);
    const name = own || kindIcon(above) || ruleIcon(above) || 'slidershorizontal';
    e.innerHTML = PH[name] ? phosphor(name) : `<svg viewBox="0 0 24 24"><path d="${P0[name]}"/></svg>`;
  }
  return e;
}
const phosphor = (name) => `<svg class="ph" viewBox="0 0 256 256"><path d="${PH[name]}"/></svg>`;

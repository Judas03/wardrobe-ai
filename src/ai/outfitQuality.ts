import type { Garment, OutfitRequest } from '../domain/index.js';

type Piece = Pick<Garment, 'label' | 'tags'>;
const description = (piece: Piece) => [piece.label, ...piece.tags.styles, ...piece.tags.occasionHints].join(' ').toLowerCase()
  .replace(/\bswear pant(s)?\b/g, 'sweatpants').replace(/\bsweat pants\b/g, 'sweatpants');

const rawIntent = (request: OutfitRequest) => [request.occasion, request.preferences ?? '', request.dressCode ?? ''].join(' ').toLowerCase().replace(/[’‘]/g, "'").replace(/\bremove (?:the )?(.{1,50}?) from (?:the )?(?:outfit|look)\b/g, 'without $1');
const negation = "(?:no|without|avoid|exclude|skip|don't(?: use| add| include| suggest| wear)?|do not(?: use| add| include| suggest| wear)?|not(?: for)?)\\s+(?:(?:any|the|my|a)\\s+)?";
const excludedTypes = [
  ['shorts', /\bshorts\b/], ['jeans|denim', /\b(?:jeans|denim)\b/], ['cargo(?: pants| trousers| shorts)?', /\bcargo\b/],
  ['hiking(?: clothes| gear| boots)?', /\bhiking\b/], ['boots?', /\bboots?\b/], ['flip[ -]?flops?', /\bflip[ -]?flops?\b/],
  ['sandals?', /\bsandals?\b/], ['sneakers?', /\bsneakers?\b/], ['loafers?', /\bloafers?\b/],
  ['hoodies?', /\bhoodies?\b/], ['blazers?', /\bblazers?\b/], ['running(?: clothes| gear)?|sportswear|athletic', /\b(?:running|athletic|sportswear)\b/],
] as const;
function pieceExclusion(request: OutfitRequest): (piece: Piece) => boolean {
  const intent = rawIntent(request);
  const accessories = new RegExp('\\b' + negation + 'accessories\\b').test(intent);
  const layers = new RegExp('\\b' + negation + '(?:layers?|jackets?|coats?)\\b').test(intent);
  const blocked = excludedTypes.filter(([words]) => new RegExp('\\b' + negation + '(?:' + words + ')\\b').test(intent));
  return piece => (accessories && piece.tags.category === 'ACCESSORY') || (layers && piece.tags.category === 'LAYER')
    || blocked.some(([, pattern]) => pattern.test(description(piece)));
}
const requestIntent = (request: OutfitRequest) => rawIntent(request).replace(new RegExp('\\b' + negation + '(?:hiking|gym|running|sport|beach|winter|formal|business)\\b', 'g'), '');

// Product defaults, not physiological temperature ratings or universal dress rules.
// A daily high cannot describe a whole day: use the low unless an outing-hour
// forecast or user-entered temperature specifies the conditions more precisely.
export function outfitRequirements(request: OutfitRequest) {
  const intent = requestIntent(request).replace(/\brunning\s+(?:some\s+)?errands?\b/g, 'errands');
  const temperature = request.temperatureC ?? request.weather?.temperatureC ?? request.weather?.temperatureMinC;
  const winter = /\b(?:winter|snow|freezing|cold weather)\b/.test(intent);
  const business = /\b(?:business|office|client|professional|formal|black[ -]tie)\b/.test(intent);
  const gym = /\b(?:gym|work[ -]?out|working\s+out|exercis(?:e|ing)|fitness|running|jogging|training|weightlifting|lifting weights|sports?|tennis|football|basketball|cycling)\b/.test(intent);
  const hiking = /\b(?:hiking|hike|trekking|trail)\b/.test(intent);
  const beach = /\b(?:beach|pool|swim\w*)\b/.test(intent);
  // A venue/activity is more specific than the generic social default.
  const social = /\b(?:date|dinner|restaurant|brunch|party|wedding|interview)\b/.test(intent) && !beach && !hiking && !gym;
  const rain = /\b(?:rain(?:ing|y)?|drizzle|showers?|wet weather)\b/.test(intent) || (request.weather?.rainProbability ?? 0) >= 60;
  const strictFormal = /\b(?:black[ -]tie|tuxedo|gala|white[ -]tie)\b/.test(intent);
  return { temperature, winter, business, gym, hiking, beach, social, strictFormal, rain,
    needsLayer: winter || (temperature !== undefined && temperature <= 15),
    hot: !winter && (temperature !== undefined ? temperature >= 26 : /\b(?:beach|hot weather|summer)\b/.test(intent)),
    weatherConflict: winter && temperature !== undefined && temperature >= 26,
  };
}

export function practicalCandidates<T extends Piece>(garments: readonly T[], request?: OutfitRequest): readonly T[] {
  if (!request) return garments;
  const rules = outfitRequirements(request);
  const explicitLayer = /\b(?:hoodie|jacket|coat|layer|sweater)\b/.test(request.preferences ?? '');
  const intent = requestIntent(request).replace(/\brunning\s+(?:some\s+)?errands?\b/g, 'errands');
  const excluded = pieceExclusion(request);
  const required = (piece: Piece) => request.requiredGarmentIds?.includes((piece as Piece & { id?: string }).id ?? '') ?? false;
  const athletic = (piece: Piece) => /\b(?:athletic|sportswear|gym|workout|running|training|fitness|joggers?|sweatpants|track pants|dry-ex)\b/.test(description(piece));
  const eligible = garments.filter(piece => {
    if (excluded(piece)) return false;
    const text = description(piece);
    if (rules.social && ['TOP', 'BOTTOM', 'ONE_PIECE', 'SHOES'].includes(piece.tags.category)) {
      if (athletic(piece) || /\b(?:hiking|cargo|flip[ -]?flops?|slides?|clogs?)\b/.test(text)) return false;
      if (piece.tags.category === 'BOTTOM' && /\bshorts\b/.test(text)) return false;
      if (piece.tags.category === 'SHOES' && /\b(?:sandals?|work boots?)\b/.test(text)) return false;
    }
    if (rules.hiking) {
      if (piece.tags.category === 'SHOES' && !/\b(?:hiking|trail|trekking)\b/.test(text)) return false;
      if (piece.tags.category === 'TOP' && /\b(?:oxford|dress shirt|formal)\b/.test(text)) return false;
      if (piece.tags.category === 'BOTTOM' && /\b(?:chinos?|jeans|formal|tailored)\b/.test(text)) return false;
    }
    if (rules.strictFormal) {
      if (piece.tags.category === 'TOP' && !/\b(?:dress shirt|tuxedo|formal)\b/.test(text)) return false;
      if (piece.tags.category === 'BOTTOM' && !/\b(?:suit trousers|tuxedo|formal)\b/.test(text)) return false;
      if (piece.tags.category === 'ONE_PIECE' && !/\b(?:gown|formal|evening)\b/.test(text)) return false;
    }
    if (piece.tags.category === 'SHOES') {
      const open = /\b(?:flip[ -]?flops?|sandals?|clogs?|slides?)\b/.test(text);
      if ((rules.gym || rules.needsLayer || rules.business) && open) return false;
      if (rules.gym && /\b(?:heels?|loafers?|dress shoes|boots?|hiking|canvas|converse)\b/.test(text)) return false;
      if (/\b(?:running|jogging)\b/.test(intent) && !athletic(piece)) return false;
      if (rules.hot && !rules.hiking && /\b(?:boots?|hiking)\b/.test(text)) return false;
      if (rules.business && /\b(?:running|athletic|gym|sportswear)\b/.test(text)) return false;
    }
    if (piece.tags.category === 'BOTTOM') {
      if ((rules.needsLayer || rules.business) && /\bshorts\b/.test(text)) return false;
      if (rules.business && /\b(?:sweatpants|joggers?|track pants|tracksuit|sportswear|athletic|gym)\b/.test(text)) return false;
      if (rules.gym && /\b(?:jeans|denim|chinos?|cargo|tailored|formal|dress pants|dress trousers|suit trousers)\b/.test(text)) return false;
    }
    if (rules.gym && piece.tags.category === 'TOP' && !athletic(piece)
      && /\b(?:shirts?|polo|oxford|linen|sweater|knit|turtleneck|formal|suit)\b/.test(text.replace(/\bt[ -]?shirt(s)?\b/g, 'tee'))) return false;
    if (rules.hot && piece.tags.category === 'TOP' && !required(piece) && /\b(?:sweater|knit|turtleneck|thermal|fleece|wool)\b/.test(text)) return false;
    if (rules.gym && piece.tags.category === 'ONE_PIECE' && !athletic(piece)) return false;
    if (rules.business && piece.tags.category === 'TOP' && /\b(?:t[ -]?shirts?|tees?|tank|graphic|hoodie|sportswear|athletic)\b/.test(text)) return false;
    if (piece.tags.category === 'ACCESSORY' && !required(piece)) {
      if (rules.social && !rules.needsLayer && !required(piece) && !/\b(?:cap|hat|sunglasses|backpack|accessor\w*)\b/.test(intent) && /\b(?:cap|hat|sunglasses|backpack)\b/.test(text)) return false;
      if (rules.gym && !rules.needsLayer && !/\b(?:cap|hat|sunglasses|backpack|gloves|scarf|accessor\w*)\b/.test(intent)) return false;
      if (/\b(?:beanie|gloves?|scarf|winter)\b/.test(text) && !rules.needsLayer) return false;
      if (/\bbackpack\b/.test(text) && !rules.hiking && !/\b(?:travel|commut\w*|work|school)\b/.test(intent)) return false;
    }
    if (piece.tags.category === 'LAYER') {
      if (rules.gym && !rules.needsLayer && !explicitLayer && !required(piece)) return false;
      if (rules.gym && /\b(?:blazer|suit|denim)\b/.test(text)) return false;
      if (((rules.temperature !== undefined && rules.temperature <= 10) || (rules.winter && rules.temperature === undefined)) && !/\b(?:down|insulated|puffer|winter coat|winter jacket|wool coat|thermal)\b/.test(text)) return false;
      if (rules.rain && !rules.needsLayer && !/\b(?:waterproof|water[ -]?resistant|rain|blocktech|shell)\b/.test(text)) return false;
      if (rules.hot && !explicitLayer && !rules.rain) return false;
      if (rules.business && /\b(?:hoodie|tracksuit|sportswear|athletic)\b/.test(text)) return false;
    }
    return true;
  });
  // Prefer activity-backed pieces across the whole wardrobe before the model sees
  // alternatives. An exact owner choice remains available if it passes exclusions.
  const athleticCategories = new Set(eligible.filter(athletic).map(piece => piece.tags.category));
  const warmTops = eligible.filter(piece => piece.tags.category === 'TOP' && /\b(?:knit|sweater|turtleneck|thermal|fleece|long[ -]sleeve)\b/.test(description(piece)));
  const coldShoes = eligible.filter(piece => piece.tags.category === 'SHOES' && /\b(?:boots?|winter|insulated)\b/.test(description(piece)));
  const everydayCategories = new Set(eligible.filter(piece => !athletic(piece)).map(piece => piece.tags.category));
  return eligible.filter(piece => {
    if (required(piece) || !['TOP', 'BOTTOM', 'SHOES'].includes(piece.tags.category)) return true;
    if (rules.temperature !== undefined && rules.temperature <= 10 && !rules.gym) {
      if (piece.tags.category === 'TOP' && warmTops.length) return warmTops.includes(piece);
      if (piece.tags.category === 'SHOES' && coldShoes.length) return coldShoes.includes(piece);
    }
    if (rules.gym && athleticCategories.has(piece.tags.category)) return athletic(piece);
    if ((rules.hot || /\b(?:errands?|groceries|shopping|walking)\b/.test(intent)) && !rules.gym && !rules.hiking && !rules.business && !/\b(?:sporty|athleisure|athletic|sportswear)\b/.test(intent) && everydayCategories.has(piece.tags.category)) return !athletic(piece);
    return true;
  });
}

// Applied to both the grammar and legacy/injected model responses. Never add an
// unchosen garment afterward to make an unsuitable suggestion appear valid.
export function meetsOutfitRequirements(pieces: readonly Piece[], request: OutfitRequest): boolean {
  const rules = outfitRequirements(request);
  return !rules.weatherConflict && practicalCandidates(pieces, request).length === pieces.length
    && (!rules.needsLayer || pieces.some(piece => piece.tags.category === 'LAYER'));
}

export function outfitRequirementMessage(request: OutfitRequest): string {
  const rules = outfitRequirements(request);
  if (rules.weatherConflict) return `You asked for winter clothing, but the selected forecast in ${request.weather?.town ?? 'this location'} is warm. Which cold destination should I plan for? You can also ask for winter styling without weather.`;
  if (rules.strictFormal) return 'I can’t make a complete black-tie outfit from the ready-to-wear pieces. I need suitable formal clothing and footwear; I won’t label a casual outfit as black tie.';
  if (rules.social) return 'I can’t make a complete outfit for this date or social occasion from the suitable ready-to-wear pieces. I need a top and full-length bottoms (or a suitable one-piece), plus appropriate footwear. I won’t substitute hiking shorts or beach flip-flops.';
  if (rules.hiking) return 'I can’t make a complete hiking outfit with the ready-to-wear clothing and footwear. Add or review suitable outdoor pieces and hiking or trail footwear.';
  if (rules.gym) return 'I cannot make a suitable workout outfit from the ready-to-wear pieces with the saved details. Add or review an exercise top, athletic shorts or flexible sports bottoms, and appropriate training or running shoes.';
  if (rules.needsLayer) return 'I cannot make a complete layered outfit from the ready-to-wear pieces with the saved details. Add or review suitable outerwear (with saved insulation details at 10°C or colder), full-length bottoms and closed footwear. I cannot verify insulation from these details.';
  if (!rules.business) return 'I can’t suggest a complete outfit right now. I need a suitable ready-to-wear top and bottom, or a one-piece. Add clothes or update their availability, then try again.';
  return 'I cannot make a suitable business outfit from the ready-to-wear pieces with the saved details. I need a shirt or other dressier top, non-sports bottoms (or a suitable one-piece), and appropriate footwear. I will not present lounge shorts or track pants as business wear.';
}

// A text explanation must not rename the selected footwear. If it does, show a
// factual composition instead of presenting the contradictory prose as advice.
export function groundedOutfitReason(reason: string, pieces: readonly Piece[], request?: OutfitRequest): string {
  if (request && outfitRequirements(request).gym) {
    const note = ' Check that you can move freely and that the footwear suits your specific workout.';
    return `For your workout: ${pieces.map(piece => piece.label).join(' + ')}`.slice(0, 399 - note.length).replace(/[ .]+$/, '') + '.' + note;
  }
  if (request && outfitRequirements(request).social) {
    const rules = outfitRequirements(request);
    const note = rules.needsLayer ? ` Layer included${rules.temperature !== undefined ? ` for ${rules.temperature}°C` : ''}; check its warmth before going out.` : ' Selected from the suitable ready-to-wear pieces for this occasion.';
    return pieces.map(piece => piece.label).join(' + ').slice(0, 399 - note.length).replace(/[ .]+$/, '') + '.' + note;
  }
  if (request) {
    const rules = outfitRequirements(request);
    const note = rules.needsLayer ? ` Outerwear selected${rules.temperature !== undefined ? ` for your ${rules.temperature}°C request` : ''}; check warmth for the conditions.`
      : rules.rain ? ' For your rainy outing. Water protection depends on the saved garment details; it is not independently verified.'
      : rules.hiking ? ' Outdoor clothing and hiking or trail footwear selected from your ready-to-wear pieces.'
      : rules.hot ? ' Selected for your warm-weather request from ready-to-wear pieces.'
      : ' Selected from your suitable ready-to-wear pieces.';
    return pieces.map(piece => piece.label).join(' + ').slice(0, 399 - note.length).replace(/[ .]+$/, '') + '.' + note;
  }
  const shoes = pieces.filter(piece => piece.tags.category === 'SHOES');
  const footwear = shoes.map(piece => [piece.label, ...piece.tags.styles].join(' ')).join(' ').toLowerCase();
  const types = [/\b(?:sneakers?|trainers?)\b/i, /\bflip[ -]?flops?\b/i, /\bsandals?\b/i, /\bboots?\b/i, /\bheels?\b/i];
  const bottomText = pieces.filter(piece => piece.tags.category === 'BOTTOM').map(description).join(' ');
  const bottomFamilies = [/\bshorts\b/i, /\b(?:trousers|pants)\b/i, /\bjeans\b/i, /\bcargo\b/i, /\bchinos?\b/i, /\bskirt\b/i];
  const falseBottom = bottomFamilies.some(type => type.test(reason) && !type.test(bottomText));
  const falseFormal = /\bformal trousers\b/i.test(reason) && pieces.some(piece => piece.tags.category === 'BOTTOM' && /\b(?:sweatpants|joggers?|track pants|shorts)\b/.test(description(piece)));
  if (types.some(type => type.test(reason) && !type.test(footwear)) || falseFormal || falseBottom) {
    return pieces.map(piece => piece.label).join(' + ').slice(0, 360) + '. Based on your saved clothing details.';
  }
  return reason;
}

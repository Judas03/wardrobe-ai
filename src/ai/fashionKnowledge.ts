import type { OutfitInferenceSnapshot } from '../domain/index.js';

export const FASHION_KNOWLEDGE_VERSION = 'fashion-foundations-v1';
// Original, compact study notes. Full provenance and application adaptations:
// docs/FASHION-KNOWLEDGE.md. No runtime scraping or external retrieval.
export const FASHION_SOURCES = [
  { id: 'usu', title: 'Design Principles for Clothing and Textiles', publisher: 'Utah State University Extension', url: 'https://extension.usu.edu/research/principles-of-design' },
  { id: 'iowa', title: 'Exploring the Elements and Principles in Clothing', publisher: 'Iowa State University Extension and Outreach', url: 'https://www.extension.iastate.edu/plymouth/files/documents/Design%20Elements%20and%20Principles%20Clothing.pdf' },
  { id: 'mia', title: 'Paris Couture: Elements and Principles of Fashion Design', publisher: 'Minneapolis Institute of Art', url: 'https://new.artsmia.org/programs/teachers-and-students/teacher-resources/education-guide-paris-couture#elements-and-principles-of-fashion-design' },
] as const;

type SourceId = typeof FASHION_SOURCES[number]['id'];
type Principle = { id: string; guidance: string; sourceIds: readonly SourceId[]; basis: 'design-study' | 'application-policy' };
const principles = {
  unity: { id: 'unity-and-intent', sourceIds: ['iowa'], basis: 'design-study',
    guidance: 'Build a coherent mood from the requested style, occasion and reviewed style tags. Let shoes and accessories support that mood. Mixing styles can be intentional when requested; no style, gender expression or culture is inherently more correct.' },
  color: { id: 'color-relationships', sourceIds: ['mia', 'iowa'], basis: 'design-study',
    guidance: 'Use reviewed color names to consider hue relationships, light-dark contrast and intensity only when known. Related colors can unify an outfit; a contrasting accent can create emphasis. Choose a quiet or expressive palette according to the request, not a universal matching rule.' },
  emphasis: { id: 'balance-and-emphasis', sourceIds: ['usu'], basis: 'design-study',
    guidance: 'Consider how color, pattern and accessories distribute visual attention. A focal piece with quieter supporting pieces is one option; a deliberately bold mix is another. Do not equate visual balance with changing or correcting the wearer’s body.' },
  rhythm: { id: 'pattern-and-rhythm', sourceIds: ['iowa', 'usu'], basis: 'design-study',
    guidance: 'Repetition of a known color or pattern can connect separates. A solid piece can support a patterned piece. Multiple patterns are an option when the user wants them; never invent print size, texture or construction details.' },
  proportion: { id: 'proportion-and-silhouette', sourceIds: ['mia', 'usu'], basis: 'design-study',
    guidance: 'Consider relationships between garment shapes, lengths and volumes only if explicitly described by the user or reviewed metadata. Unknown fit stays unknown. Offer conditional styling ideas rather than claiming a garment is fitted, oversized or flattering for a body type.' },
  practical: { id: 'occasion-and-layering', sourceIds: [], basis: 'application-policy',
    guidance: 'Honor the stated dress code, activity and comfort needs before visual preferences. Use the actual outing-hour forecast when present. Do not add a layer just because one exists, especially in warm weather. Unknown fabric, warmth, waterproofing and walking comfort must not become claims.' },
  feedback: { id: 'feedback-and-rotation', sourceIds: [], basis: 'application-policy',
    guidance: 'Use supplied ratings as feedback on those combinations, not proof of a permanent color, gender or style preference. Favor better-rated combinations when equally suitable; vary recent looks when alternatives exist. A current request to repeat or change style takes priority. Do not claim model training or guaranteed improvement.' },
} as const satisfies Record<string, Principle>;

export function fashionKnowledge(snapshot: OutfitInferenceSnapshot) {
  const selected: Principle[] = [principles.unity, principles.practical];
  const garments = snapshot.availableGarments;
  const described = [snapshot.request.occasion, snapshot.request.preferences ?? '', ...garments.flatMap(piece => piece.tags.styles)].join(' ');
  if (garments.some(piece => piece.tags.colors.length)) selected.push(principles.color);
  if (garments.some(piece => piece.tags.pattern && !/^(?:solid|plain)$/i.test(piece.tags.pattern.trim()))) selected.push(principles.rhythm);
  if (/\b(?:silhouette|proportion|oversized|fitted|loose|boxy|cropped|wide[- ]leg|length|volume)\b/i.test(described)) selected.push(principles.proportion);
  if (snapshot.ratings.length || snapshot.recentWear.length) selected.push(principles.feedback);
  if (selected.length < 6) selected.push(principles.emphasis);
  return { version: FASHION_KNOWLEDGE_VERSION, principles: selected.slice(0, 6) };
}

export const FASHION_REASONING_INSTRUCTION = `Use stylingKnowledge as flexible guidance, not laws or garment facts.
First satisfy availability, completeness, the explicit request, dress code and known weather/comfort needs. Then compare color, pattern and style relationships using only supplied evidence; use ratings and recent wear as soft context. Current user preferences override generic design defaults.
Always choose one supplied pair of shoes when available. Layers and accessories should earn their place. If alternatives are possible, make them meaningfully different.
Compare ALL top-bottom choices for the requested mood before choosing. Do not stop at a shared color or the first available pair. For a casual graphic tee, prefer a bottom with reviewed casual cues over known formal/suit trousers, unless the user asks for mixed styles. A light neutral color alone does not make two pieces work. Use the selected shoes to support the same mood. For an intentional style contrast, explain the contrast rather than calling it a natural match.
Each reason must name the actual selected top/one-piece and bottom, explain their reviewed style or pattern relationship, and explain the selected shoes when supplied. Avoid empty praise such as versatile, stylish, perfect, sophisticated, or great for everyday wear. If the bottom is only labelled pant with no useful style cues, do not invent its cut or dressiness; prefer a better-described alternative when available. If it is the only supporting piece, work with its known category/colors and state the limit briefly. Do not block a complete outfit merely to ask for optional pants preferences. Unknown style is a gap, not evidence of compatibility.
Use everyday language, not principle IDs, study notes or academic labels.
Never infer fabric, fit, body shape, skin tone, gender, cultural rules, waterproofing or warmth from a color/category. If an essential detail is unknown, ask one focused question. Never claim these suggestions are objectively best or that ratings trained the model.`;

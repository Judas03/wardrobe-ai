import { stylingCopy, type StylingChoice } from '../../ai/stylingGuide.js';
import { garmentDetails } from '../../ai/garmentDetails.js';
import type { Garment } from '../../domain/index.js';

const colors: Record<string, string> = { white: '#f7f5ef', ivory: '#eee8d9', cream: '#e8dfc7', beige: '#d3bfa1', tan: '#b8966d', navy: '#374763', blue: '#6686a6', black: '#3d3b43', gray: '#939097', grey: '#939097', brown: '#906c53', green: '#819580', sage: '#a0b29a', red: '#bb666b', pink: '#d6a6b8', purple: '#9984ac' };
const color = (garment: Garment | undefined, fallback: string) => colors[garment?.tags.colors[0]?.toLowerCase() ?? ''] ?? fallback;

/** App-authored flat garment studies, never a photo trace or a body/fit model. */
export function StylingIllustration({ choice, garment, selected = [] }: { choice: StylingChoice; garment?: Garment; selected?: readonly Garment[] }) {
  if (!stylingCopy[choice]?.visual) return null;
  const bottom = selected.find(item => item.tags.category === 'BOTTOM');
  const inner = selected.find(item => item.tags.category === 'TOP' || item.tags.category === 'ONE_PIECE');
  const details = garment ? garmentDetails(garment) : undefined;
  const bottomShape = bottom ? garmentDetails(bottom).bottomShape : 'generic';
  const topColor = color(choice === 'OPEN_LAYER' ? inner : garment, 'var(--rose)');
  const bottomColor = color(bottom, 'var(--sage)');
  const labels: Partial<Record<StylingChoice, [string, string]>> = { FRONT_TUCK: ['Hem out', 'Center front tucked'], FULL_TUCK: ['Hem out', 'Hem tucked all around'], UNTUCKED: ['Hem tucked', 'Hem left outside'], ROLL_SLEEVES: ['Sleeves down', 'Cuffs folded twice'], OPEN_LAYER: ['Front closed', 'Front left open'] };
  const pane = (changed: boolean) => {
    const hem = changed ? choice === 'FULL_TUCK' ? 126 : 151 : choice === 'UNTUCKED' ? 126 : 151;
    const long = choice === 'ROLL_SLEEVES' || details?.longSleeves;
    const shirt = long
      ? `M85 18L58 32L35 ${changed && choice === 'ROLL_SLEEVES' ? 105 : 155}L59 ${changed && choice === 'ROLL_SLEEVES' ? 111 : 160}L79 65L79 ${hem}H161V65L181 ${changed && choice === 'ROLL_SLEEVES' ? 111 : 160}L205 ${changed && choice === 'ROLL_SLEEVES' ? 105 : 155}L182 32L155 18Q120 37 85 18Z`
      : `M85 18L57 34L39 73L67 86L79 65V${hem}H161V65L173 86L201 73L183 34L155 18Q120 37 85 18Z`;
    return <g stroke="var(--ink)" strokeWidth="1.5" strokeLinejoin="round">
      <path d={bottomShape === 'skirt' ? 'M81 128H159L184 286H56Z' : bottomShape === 'shorts' ? 'M80 128H160L166 208H128L120 158L112 208H74Z' : 'M80 128H160L169 294H132L120 174L108 294H71Z'} fill={bottomColor} />
      <path d="M83 140H157M120 140V166M87 145L82 167M153 145L158 167" fill="none" opacity=".45" />
      <path d={shirt} fill={topColor} />
      <path d="M85 18Q120 55 155 18M81 25Q120 61 159 25" fill="none" opacity=".5" />
      {details?.graphic && <g opacity=".75"><rect x="99" y="65" width="42" height="38" rx="3" fill="var(--ink)" stroke="none" /><path d="M105 91L116 73L130 93L136 82" stroke={topColor} fill="none" strokeWidth="3" /></g>}
      {changed && choice === 'FRONT_TUCK' && <><path d="M79 151L100 148L109 128H131L140 148L161 151V126H79Z" fill={bottomColor} stroke="none" /><path d="M79 151L100 148L109 128H131L140 148L161 151" stroke="var(--plum)" strokeWidth="3.5" fill="none" /><path d="M111 113L120 122L129 113M120 102V122" stroke="var(--plum)" strokeWidth="2.5" fill="none" /></>}
      {changed && choice === 'FULL_TUCK' && <><path d="M80 128H160M80 135H160" stroke="var(--plum)" strokeWidth="3" /><path d="M98 108V123L92 117M98 123L104 117M142 108V123L136 117M142 123L148 117" fill="none" stroke="var(--plum)" strokeWidth="2.5" /></>}
      {changed && choice === 'UNTUCKED' && <><path d="M80 151H160" stroke="var(--plum)" strokeWidth="3.5" /><path d="M69 131H62V151H69M171 131H178V151H171" stroke="var(--plum)" fill="none" strokeWidth="2" /></>}
      {changed && choice === 'ROLL_SLEEVES' && <><path d="M35 105L59 111L64 96L40 90ZM181 111L205 105L200 90L176 96Z" fill="var(--sage)" stroke="var(--plum)" strokeWidth="2.5" /><path d="M38 98L62 104M178 104L202 98" stroke="var(--plum)" strokeWidth="2" /><path d="M25 139Q10 116 23 99L20 111M23 99L12 103M215 139Q230 116 217 99L220 111M217 99L228 103" fill="none" stroke="var(--plum)" strokeWidth="2" /></>}
      {choice === 'OPEN_LAYER' && (changed ? <><path d="M85 15L58 31L31 159L56 165L77 77L70 194L102 194L105 61Z" fill={color(garment, 'var(--rose)')} /><path d="M155 15L182 31L209 159L184 165L163 77L170 194L138 194L135 61Z" fill={color(garment, 'var(--rose)')} /><path d="M105 61L88 87M135 61L152 87M106 155H96M134 155H144" fill="none" stroke="var(--plum)" strokeWidth="3" /></> : <><path d="M85 15L58 31L31 159L56 165L77 77L73 194H167L163 77L184 165L209 159L182 31L155 15L120 44Z" fill={color(garment, 'var(--rose)')} /><path d="M120 44V194M85 15L102 61L120 44L138 61L155 15" fill="none" />{[83,111,139,167].map(y => <circle key={y} cx="127" cy={y} r="2" fill="var(--ink)" />)}</>)}
    </g>;
  };
  return <svg className="styling-illustration" viewBox="0 0 560 390" role="img" aria-label={`Generic illustration: ${stylingCopy[choice].title}. Before and after garment diagrams.`} data-styling-choice={choice}>
    <rect x="1" y="1" width="558" height="388" rx="16" fill="var(--fog)" />
    <rect x="300" y="42" width="244" height="325" rx="12" fill="var(--surface)" />
    <g fontFamily="inherit" fontSize="13" fill="var(--muted)" textAnchor="middle"><text x="135" y="28">Starting point</text><text x="422" y="28">Try this</text></g>
    <g transform="translate(15 46)">{pane(false)}</g><g transform="translate(302 46)">{pane(true)}</g>
    <path d="M261 185H287L279 177M287 185L279 193" fill="none" stroke="var(--plum)" strokeWidth="2.5" />
    <g fontFamily="inherit" fontSize="11" fill="var(--muted)" textAnchor="middle"><text x="135" y="373">{labels[choice]?.[0]}</text><text x="422" y="373">{labels[choice]?.[1]}</text></g>
  </svg>;
}

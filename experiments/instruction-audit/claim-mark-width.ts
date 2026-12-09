import { assignInitials } from '../../apps/wbs/fe-01/src/components/wbs/initials';

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const plans = [
  {
    scenario: 'ten holders with the same first letters',
    names: Array.from({ length: 10 }, (_, i) => 'a'.repeat(i + 2)),
  },
  { scenario: 'uppercase expansion', names: ['ßa'] },
];
const violations: string[] = [];
for (const { scenario, names } of plans) {
  const marks = assignInitials(names);
  if (new Set(marks.values()).size !== names.length) violations.push(scenario + ': repeated mark');
  for (const [name, mark] of marks) {
    const width = [...characters.segment(mark)].length;
    if (width > 2) violations.push(`${scenario}: ${name} → ${mark} (${String(width)} graphemes)`);
  }
}
if (violations.length > 0) throw new Error(violations.join('\n'));

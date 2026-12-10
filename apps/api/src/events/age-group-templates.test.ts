import { describe, expect, it } from 'vitest';
import { AGE_GROUP_TEMPLATES, findTemplate } from './age-group-templates.js';

describe('age group templates', () => {
  it('has unique template ids', () => {
    const ids = AGE_GROUP_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('offers the German Cycling (BDR) road racing classes', () => {
    const template = findTemplate('german-cycling-road');
    expect(template).toBeDefined();
    const names = template?.ageGroups.map((group) => group.name) ?? [];
    expect(names).toEqual(
      expect.arrayContaining([
        'Schüler U11',
        'Schüler U13',
        'Schüler U15',
        'Jugend m U17',
        'Junioren U19',
        'Männer U23',
        'Männer Elite',
        'Masters 1',
        'Masters 2',
        'Masters 3',
        'Masters 4',
        'Schülerinnen U11',
        'Jugend w U17',
        'Juniorinnen U19',
        'Frauen U23',
        'Frauen Elite',
        'Frauen Masters',
      ]),
    );
  });

  it.each(AGE_GROUP_TEMPLATES.map((template) => [template.id, template] as const))(
    'covers every age exactly once per gender in %s',
    (_id, template) => {
      for (const gender of ['male', 'female', 'any'] as const) {
        const groups = template.ageGroups
          .filter((group) => group.genderFilter === gender)
          .sort((a, b) => a.minValue - b.minValue);
        if (groups.length === 0) continue;
        // Contiguous from age 0: no gap, no overlap.
        expect(groups[0]?.minValue).toBe(0);
        for (let i = 1; i < groups.length; i += 1) {
          expect(groups[i]?.minValue).toBe((groups[i - 1]?.maxValue ?? 0) + 1);
        }
      }
    },
  );
});

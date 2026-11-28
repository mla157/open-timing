/** Age group templates the organizer can start from and then edit (Req 3.5). Ranges are ages. */
import type { GenderFilter } from '@open-timing/shared';

export interface TemplateAgeGroup {
  name: string;
  genderFilter: GenderFilter;
  minValue: number;
  maxValue: number;
}

export interface AgeGroupTemplate {
  id: string;
  name: string;
  ageGroups: TemplateAgeGroup[];
}

const MAX_AGE = 120;

/** One group per band and gender, e.g. `M 30-39` and `W 30-39`. */
function bands(bounds: readonly [number, number][]): TemplateAgeGroup[] {
  const label = (min: number, max: number): string =>
    max >= MAX_AGE ? `${min}+` : min === 0 ? `U${max + 1}` : `${min}-${max}`;
  return bounds.flatMap(([min, max]) =>
    (
      [
        ['male', 'M'],
        ['female', 'W'],
      ] as const
    ).map(([genderFilter, prefix]) => ({
      name: `${prefix} ${label(min, max)}`,
      genderFilter,
      minValue: min,
      maxValue: max,
    })),
  );
}

export const AGE_GROUP_TEMPLATES: readonly AgeGroupTemplate[] = [
  {
    id: 'ten-year',
    name: 'Ten-year bands',
    ageGroups: bands([
      [0, 17],
      [18, 29],
      [30, 39],
      [40, 49],
      [50, 59],
      [60, MAX_AGE],
    ]),
  },
  {
    id: 'five-year',
    name: 'Five-year bands',
    ageGroups: bands([
      [0, 14],
      [15, 19],
      [20, 24],
      [25, 29],
      [30, 34],
      [35, 39],
      [40, 44],
      [45, 49],
      [50, 54],
      [55, 59],
      [60, 64],
      [65, 69],
      [70, MAX_AGE],
    ]),
  },
  {
    id: 'youth-adults',
    name: 'Youth and adults (all genders)',
    ageGroups: [
      { name: 'Youth U18', genderFilter: 'any', minValue: 0, maxValue: 17 },
      { name: 'Adults', genderFilter: 'any', minValue: 18, maxValue: 59 },
      { name: 'Seniors 60+', genderFilter: 'any', minValue: 60, maxValue: MAX_AGE },
    ],
  },
];

export function findTemplate(id: string): AgeGroupTemplate | undefined {
  return AGE_GROUP_TEMPLATES.find((t) => t.id === id);
}

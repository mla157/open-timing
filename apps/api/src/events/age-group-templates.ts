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

/**
 * German Cycling (formerly BDR, Bund Deutscher Radfahrer) road racing classes as ages.
 *
 * The federation assigns a class by birth year ("Jahrgang", BDR Sportordnung 4.5), so an event
 * using this template should set its age basis to the event year. Ages follow the licence year
 * table of rad-net.de: U11 up to 10, U13 11/12, U15 13/14, U17 15/16, U19 17/18, U23 19-22,
 * Elite from 23, Masters 1-4 from 30 in ten-year steps. Elite is cut at 29 because Masters riders
 * may also race Elite (4.5.1.2): with 23+ both groups would overlap and a start number would
 * have no single group. The youth classes start at age 0 so a younger participant still lands
 * in U11 instead of in no group.
 */
const GERMAN_CYCLING_ROAD: TemplateAgeGroup[] = [
  { name: 'Schüler U11', genderFilter: 'male', minValue: 0, maxValue: 10 },
  { name: 'Schüler U13', genderFilter: 'male', minValue: 11, maxValue: 12 },
  { name: 'Schüler U15', genderFilter: 'male', minValue: 13, maxValue: 14 },
  { name: 'Jugend m U17', genderFilter: 'male', minValue: 15, maxValue: 16 },
  { name: 'Junioren U19', genderFilter: 'male', minValue: 17, maxValue: 18 },
  { name: 'Männer U23', genderFilter: 'male', minValue: 19, maxValue: 22 },
  { name: 'Männer Elite', genderFilter: 'male', minValue: 23, maxValue: 29 },
  { name: 'Masters 1', genderFilter: 'male', minValue: 30, maxValue: 39 },
  { name: 'Masters 2', genderFilter: 'male', minValue: 40, maxValue: 49 },
  { name: 'Masters 3', genderFilter: 'male', minValue: 50, maxValue: 59 },
  { name: 'Masters 4', genderFilter: 'male', minValue: 60, maxValue: MAX_AGE },
  { name: 'Schülerinnen U11', genderFilter: 'female', minValue: 0, maxValue: 10 },
  { name: 'Schülerinnen U13', genderFilter: 'female', minValue: 11, maxValue: 12 },
  { name: 'Schülerinnen U15', genderFilter: 'female', minValue: 13, maxValue: 14 },
  { name: 'Jugend w U17', genderFilter: 'female', minValue: 15, maxValue: 16 },
  { name: 'Juniorinnen U19', genderFilter: 'female', minValue: 17, maxValue: 18 },
  { name: 'Frauen U23', genderFilter: 'female', minValue: 19, maxValue: 22 },
  { name: 'Frauen Elite', genderFilter: 'female', minValue: 23, maxValue: 29 },
  { name: 'Frauen Masters', genderFilter: 'female', minValue: 30, maxValue: MAX_AGE },
];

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
  {
    id: 'german-cycling-road',
    name: 'German Cycling (BDR) road racing',
    ageGroups: GERMAN_CYCLING_ROAD,
  },
];

export function findTemplate(id: string): AgeGroupTemplate | undefined {
  return AGE_GROUP_TEMPLATES.find((t) => t.id === id);
}

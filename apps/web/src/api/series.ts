import type { ApiClient } from './client';
import type {
  CreateSeriesInput,
  SeriesDetail,
  SeriesInfo,
  SeriesSummary,
  UpdateSeriesInput,
} from './types';

const enc = encodeURIComponent;

/** Championship series over several events (`docs/spec/series-ranking.md`). */
export function seriesApi(client: ApiClient) {
  const one = (seriesId: string) => `/api/series/${enc(seriesId)}`;
  const series = async (promise: Promise<{ series: SeriesInfo }>) => (await promise).series;

  return {
    /** Administrators see all series, organizers their own. */
    list: async () => (await client.json<{ series: SeriesSummary[] }>('GET', '/api/series')).series,
    create: (input: CreateSeriesInput) =>
      series(client.json<{ series: SeriesInfo }>('POST', '/api/series', { body: input })),
    /** The series with its events and the aggregated ranking, times formatted for `locale`. */
    get: (seriesId: string, locale?: string) =>
      client.json<SeriesDetail>('GET', one(seriesId), {
        ...(locale !== undefined ? { query: { locale } } : {}),
      }),
    /** Switching to `sum` clears `bestOf`; `best_of` requires one. */
    update: (seriesId: string, input: UpdateSeriesInput) =>
      series(client.json<{ series: SeriesInfo }>('PATCH', one(seriesId), { body: input })),
    remove: (seriesId: string) => client.json<undefined>('DELETE', one(seriesId)),
    addEvent: (seriesId: string, eventId: string) =>
      client.json<undefined>('POST', `${one(seriesId)}/events`, { body: { eventId } }),
    removeEvent: (seriesId: string, eventId: string) =>
      client.json<undefined>('DELETE', `${one(seriesId)}/events/${enc(eventId)}`),
  };
}

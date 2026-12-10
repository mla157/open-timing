import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api';
import { createFakeApi } from '../../test/fake-api';
import { RESULTS_REFRESH_MS, useResults } from './use-results';

const published = {
  state: 'published',
  event: {
    id: 'e1',
    name: 'City Time Trial',
    date: '2026-12-20',
    location: 'Test track',
    timeResolution: 'milliseconds',
    certificatesEnabled: false,
    abbreviateNames: false,
    hasAccessPassword: false,
  },
  locale: 'en',
  ageGroups: [],
  results: [],
};

function setup() {
  const fake = createFakeApi({ 'GET /api/public/events/e1/results': { body: published } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={fake.api}>{children}</ApiProvider>
  );
  const hook = renderHook(() => useResults('e1', undefined, 'en'), { wrapper });
  const resultCalls = () =>
    fake.calls.filter((call) => call.path === '/api/public/events/e1/results').length;
  return { fake, hook, resultCalls };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useResults live refresh', () => {
  it('asks the server again while the published results are shown', async () => {
    vi.useFakeTimers();
    const { hook, resultCalls } = setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(hook.result.current.view.kind).toBe('published');
    const before = resultCalls();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESULTS_REFRESH_MS);
    });
    expect(resultCalls()).toBe(before + 1);
  });

  it('does not poll when the results are not published', async () => {
    vi.useFakeTimers();
    const fake = createFakeApi({
      'GET /api/public/events/e1/results': { body: { state: 'not_published' } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={fake.api}>{children}</ApiProvider>
    );
    const { result } = renderHook(() => useResults('e1', undefined, 'en'), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.view.kind).toBe('not_published');
    const before = fake.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESULTS_REFRESH_MS * 2);
    });
    expect(fake.calls.length).toBe(before);
  });
});

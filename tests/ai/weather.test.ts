import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWeatherService, type Town } from '../../src/weather/weather.js';
const town: Town = { id: 1, name: 'Bangkok', country: 'Thailand', admin1: 'Bangkok', latitude: 13.75, longitude: 100.5, timezone: 'Asia/Bangkok' };
const forecast = { timezone: 'Asia/Bangkok', daily: { time: ['2026-11-29', '2026-11-30'], temperature_2m_min: [24, 25], temperature_2m_max: [31, 32], precipitation_probability_max: [20, 60], weather_code: [2, 61], wind_speed_10m_max: [12, 15] } };
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());
describe('town-level weather service', () => {
  it('does not fetch weather after the browser request budget is exhausted', async () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ weather: Array(30).fill(Date.now()) }), setItem: vi.fn() });
    const fetcher = vi.fn<typeof fetch>();
    expect(await createWeatherService(fetcher).search('Bangkok', signal())).toMatchObject({ ok: false, error: { message: expect.stringContaining('Too many requests') } });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(['Bangkok', 'Bangkok, thailand', '  BANGKOK ,  Thailand  '])('selects a unique exact city match without asking about nearby districts: %s', async query => {
    const results = [{ ...town, id: 2, name: 'Bangkok Noi' }, town, { ...town, id: 3, name: 'Bangkok Yai' }];
    const service = createWeatherService(async () => new Response(JSON.stringify({ results })));
    expect(await service.search(query, signal())).toEqual({ ok: true, value: [town] });
  });
  it('keeps genuine ambiguity and partial matches instead of selecting the first result', async () => {
    const results = [{ ...town, id: 2, name: 'Springfield', country: 'United States', admin1: 'Illinois' },
      { ...town, id: 3, name: 'Springfield', country: 'United States', admin1: 'Missouri' }];
    const service = createWeatherService(async () => new Response(JSON.stringify({ results })));
    for (const query of ['Springfield', 'Springfield, United States', 'Spring']) {
      expect(await service.search(query, signal())).toEqual({ ok: true, value: results });
    }
  });
  it('sends only an encoded town query to a fixed host and returns multiple choices', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ results: [town, { ...town, id: 2, country: 'Other' }] })));
    const service = createWeatherService(fetcher);
    expect(await service.search('Bangkok & x=test', signal())).toMatchObject({ ok: true, value: [{ name: 'Bangkok' }, { id: 2 }] });
    const url = fetcher.mock.calls[0][0] as URL;
    expect(url.origin).toBe('https://geocoding-api.open-meteo.com');
    expect(url.searchParams.get('name')).toBe('Bangkok & x=test'); expect(url.searchParams.has('x')).toBe(false);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  });
  it('uses town-local provider dates for tomorrow, with attributed bounds rather than guessed weather', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(forecast)));
    const result = await createWeatherService(fetcher).forecast(town, 'TOMORROW', signal());
    expect(result).toMatchObject({ ok: true, value: { date: '2026-11-30', temperatureMinC: 25, temperatureMaxC: 32, rainProbability: 60, summary: 'Rain', source: 'OPEN_METEO' } });
    expect((fetcher.mock.calls[0][0] as URL).searchParams.get('timezone')).toBe('auto');
  });
  it('uses the requested local outing hour instead of the daily temperature range', async () => {
    const data={...forecast,hourly:{time:['2026-11-29T17:00','2026-11-30T17:00'],temperature_2m:[29,28],precipitation_probability:[5,35],weather_code:[1,61],wind_speed_10m:[8,10]}};
    const fetcher=vi.fn<typeof fetch>(async()=>new Response(JSON.stringify(data)));
    const result=await createWeatherService(fetcher).forecast(town,'TODAY',signal(),'17:00');
    expect(result).toMatchObject({ok:true,value:{date:'2026-11-29',localTime:'17:00',temperatureC:29,rainProbability:5,summary:'Partly cloudy'}});
    expect((fetcher.mock.calls[0][0] as URL).searchParams.get('hourly')).toContain('temperature_2m');
  });
  it('does not mislabel daily weather as an hourly forecast when the hour is missing', async () => {
    const result=await createWeatherService(async()=>new Response(JSON.stringify(forecast))).forecast(town,'TODAY',signal(),'17:00');
    expect(result).toMatchObject({ok:false,error:{code:'UNAVAILABLE'}});
  });
  it('fails closed for missing/null/invalid weather and exposes no raw provider errors', async () => {
    for (const value of [{}, { ...forecast, daily: { ...forecast.daily, temperature_2m_min: [null, 1] } }]) {
      const result = await createWeatherService(async () => new Response(JSON.stringify(value))).forecast(town, 'TODAY', signal());
      expect(result).toMatchObject({ ok: false, error: { code: 'UNAVAILABLE' } });
    }
    const result = await createWeatherService(async () => { throw new Error('PRIVATE_DETAIL'); }).search('Bangkok', signal());
    expect(JSON.stringify(result)).not.toContain('PRIVATE_DETAIL');
  });
  it('does not make a request after cancellation and reports no-match help', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{}'));
    const service = createWeatherService(fetcher); const c = new AbortController(); c.abort();
    expect(await service.search('Bangkok', c.signal)).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await service.search('Not a real town', signal())).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});

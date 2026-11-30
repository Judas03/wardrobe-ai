import { z } from 'zod';
import { limitRequest, RequestLimitError } from '../security/requestLimits.js';
import type { OutfitWeatherContext, Result } from '../domain/index.js';

export const townSchema = z.object({ id: z.number().int(), name: z.string().min(1).max(100),
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
  country: z.string().max(100).default(''), admin1: z.string().max(100).default(''), timezone: z.string().max(80) });
export type Town = z.infer<typeof townSchema>;
export type WeatherDay = 'TODAY' | 'TOMORROW';
type WeatherResult<T> = Result<T, { code: 'CANCELLED' | 'UNAVAILABLE' | 'NOT_FOUND'; message: string }>;
export interface WeatherService {
  search(query: string, signal: AbortSignal): Promise<WeatherResult<readonly Town[]>>;
  forecast(town: Town, day: WeatherDay, signal: AbortSignal, time?: string): Promise<WeatherResult<OutfitWeatherContext>>;
}
export function weatherDescription(code: number): string {
  if (code === 0) return 'Clear skies';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Foggy';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Rain showers';
  if (code <= 86) return 'Snow showers';
  if (code <= 99) return 'Thunderstorms';
  return 'Variable conditions';
}
export function townLabel(town: Town): string {
  return [town.name, town.admin1 !== town.name ? town.admin1 : '', town.country].filter(Boolean).join(', ');
}
export function forecastTemperature(forecast: OutfitWeatherContext): string {
  return forecast.temperatureC !== undefined ? `${Math.round(forecast.temperatureC)}°C`
    : `${Math.round(forecast.temperatureMinC)}–${Math.round(forecast.temperatureMaxC)}°C`;
}
export function createWeatherService(fetcher: typeof fetch = fetch): WeatherService {
  async function json(url: URL, signal: AbortSignal) {
    await limitRequest(['weather'], signal);
    const response = await fetcher(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!response.ok) throw new Error();
    const body = await response.text();
    if (body.length > 100_000) throw new Error();
    return JSON.parse(body);
  }
  function failure<T>(signal: AbortSignal, error?: unknown): WeatherResult<T> {
    if (!signal.aborted && error instanceof RequestLimitError) return { ok: false, error: { code: 'UNAVAILABLE', message: error.message } };
    return { ok: false, error: { code: signal.aborted ? 'CANCELLED' : 'UNAVAILABLE',
      message: 'I can’t reach the weather service right now. We can pick an outfit without the forecast.' } };
  }
  return {
    async search(query, signal) {
      if (signal.aborted) return failure(signal);
      const input = query.trim();
      if (input.length < 2 || input.length > 100) return { ok: false, error: { code: 'NOT_FOUND', message: 'Which town and country do you mean?' } };
      try {
        const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
        url.search = new URLSearchParams({ name: input, count: '5', language: 'en', format: 'json' }).toString();
        const data = z.object({ results: z.array(townSchema).max(5).optional() }).parse(await json(url, signal));
        if (signal.aborted) return failure(signal);
        const towns = data.results ?? [];
        // Nearby districts often accompany an exact city result. Only collapse
        // the choices when exactly one validated result matches the full query.
        const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ');
        const exact = towns.filter(town => [town.name, townLabel(town), `${town.name}, ${town.country}`]
          .some(label => normalize(label) === normalize(input)));
        return towns.length ? { ok: true, value: exact.length === 1 ? exact : towns }
          : { ok: false, error: { code: 'NOT_FOUND', message: 'I couldn’t find that town. Try adding its country.' } };
      } catch (error) { return failure(signal, error); }
    },
    async forecast(input, day, signal, time) {
      try {
        if (signal.aborted) return failure(signal);
        const town = townSchema.parse(input);
        if (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error();
        const url = new URL('https://api.open-meteo.com/v1/forecast');
        url.search = new URLSearchParams({ latitude: String(town.latitude), longitude: String(town.longitude),
          daily: 'temperature_2m_min,temperature_2m_max,precipitation_probability_max,weather_code,wind_speed_10m_max',
          ...(time ? { hourly: 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m' } : {}),
          forecast_days: '2', timezone: 'auto', temperature_unit: 'celsius', wind_speed_unit: 'kmh' }).toString();
        const temperatures = z.array(z.number().min(-90).max(65)).length(2);
        const data = z.object({ timezone: z.string().min(1).max(80), hourly: z.object({
          time: z.array(z.string()).max(72), temperature_2m: z.array(z.number().min(-90).max(65)).max(72),
          precipitation_probability: z.array(z.number().min(0).max(100)).max(72),
          weather_code: z.array(z.number().int().min(0).max(99)).max(72), wind_speed_10m: z.array(z.number().min(0).max(500)).max(72),
        }).optional(), daily: z.object({
          time: z.array(z.iso.date()).length(2), temperature_2m_min: temperatures, temperature_2m_max: temperatures,
          precipitation_probability_max: z.array(z.number().min(0).max(100)).length(2),
          weather_code: z.array(z.number().int().min(0).max(99)).length(2),
          wind_speed_10m_max: z.array(z.number().min(0).max(500)).length(2),
        }) }).parse(await json(url, signal));
        if (signal.aborted) return failure(signal);
        const index = day === 'TOMORROW' ? 1 : 0;
        const d = data.daily;
        if (d.temperature_2m_min[index] > d.temperature_2m_max[index]) throw new Error();
        let hour: { localTime: string; temperatureC: number; rainProbability: number; windKph: number; summary: string } | undefined;
        if (time) {
          const hourly = data.hourly;
          const localTime = `${time.slice(0, 2)}:00`;
          const row = hourly?.time.indexOf(`${d.time[index]}T${localTime}`) ?? -1;
          if (!hourly || row < 0 || Object.values(hourly).some(values => values.length !== hourly.time.length)) throw new Error();
          hour = { localTime, temperatureC: hourly.temperature_2m[row], rainProbability: hourly.precipitation_probability[row],
            windKph: hourly.wind_speed_10m[row], summary: weatherDescription(hourly.weather_code[row]) };
        }
        // Dates come from the town-local API day boundaries, not this browser's timezone.
        return { ok: true, value: { town: townLabel(town).slice(0, 160), date: d.time[index], timezone: data.timezone,
          temperatureMinC: d.temperature_2m_min[index], temperatureMaxC: d.temperature_2m_max[index],
          rainProbability: d.precipitation_probability_max[index], windKph: d.wind_speed_10m_max[index],
          summary: weatherDescription(d.weather_code[index]), fetchedAt: new Date().toISOString(), source: 'OPEN_METEO', ...hour } };
      } catch (error) { return failure(signal, error); }
    },
  };
}

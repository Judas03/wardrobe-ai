import type { CloudFallbackFactory } from '../../src/ai/cloudFallback.js';
import { CloudFallbackError, type CloudErrorCode } from '../../src/ai/cloudErrors.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AssistantWorkspace } from '../../src/features/chat/AssistantWorkspace.js';
import { createChatAgent } from '../../src/ai/chatAgent.js';
import { createOutfitService, type OutfitClient } from '../../src/ai/outfitRecommendations.js';
import { createWardrobeRepository } from '../../src/storage/index.js';
import { createWeatherService } from '../../src/weather/weather.js';
import type { Category, PhotoTaggingService } from '../../src/domain/index.js';
import { createStylingService } from '../../src/ai/stylingGuide.js';
import { createTryOnService, type TryOnClient } from '../../src/ai/tryOn.js';
import '../../src/styles.css';

const opened = await createWardrobeRepository({ databaseName: 'chat-browser-regression' });
if (!opened.ok) throw new Error('Cannot open synthetic database');
const repository = opened.value.repository;
async function seed(label: string, category: Category, color: string) {
  const c = document.createElement('canvas'); c.width = 300; c.height = 400;
  const ctx = c.getContext('2d')!; ctx.fillStyle = '#eee9e5'; ctx.fillRect(0, 0, 300, 400); ctx.fillStyle = color;
  if (category === 'TOP') { ctx.beginPath(); for (const [x,y] of [[75,65],[25,100],[50,160],[80,145],[80,330],[220,330],[220,145],[250,160],[275,100],[225,65],[185,90],[115,90]]) ctx.lineTo(x,y); ctx.closePath(); ctx.fill(); }
  else { ctx.beginPath(); for (const [x,y] of [[70,55],[230,55],[235,340],[160,340],[150,180],[140,340],[65,340]]) ctx.lineTo(x,y); ctx.closePath(); ctx.fill(); }
  const blob = await new Promise<Blob>(resolve => c.toBlob(blob => resolve(blob!), 'image/png'));
  await repository.addReviewedGarment({ label, tags: { category, colors: [color === '#435a7c' ? 'blue' : 'black'], pattern: 'solid', styles: ['casual'], occasionHints: [] },
    ownerApproved: true, availability: 'AVAILABLE', tagOrigin: 'MANUAL', photo: { blob, width: 300, height: 400, mimeType: 'image/png' } });
}
if (!sessionStorage.getItem('chat-seeded')) { await repository.deleteAllLocalData(); await seed('Blue shirt', 'TOP', '#435a7c'); await seed('Black trousers', 'BOTTOM', '#45454b'); sessionStorage.setItem('chat-seeded', 'true'); }
type Pending = { request: Parameters<OutfitClient['generate']>[0]; signal?: AbortSignal; constraint?: object; resolve: (value: Awaited<ReturnType<OutfitClient['generate']>>) => void };
const plans: Pending[] = []; const outfits: Pending[] = [];
const stylingRequests: Pending[] = [];
const tryOnRequests: { request: Parameters<TryOnClient['generate']>[0]; signal?: AbortSignal; constraint?: object; resolve: (value: Awaited<ReturnType<TryOnClient['generate']>>) => void; reject: (error: unknown) => void }[] = [];
let tryOnEnabled = false; let tryOnInitializations = 0; let attested = 0;
const tryOn = createTryOnService(() => {
  ++tryOnInitializations;
  return { verifyAppCheck: async () => { ++attested; }, generate: (request, options) => new Promise((resolve, reject) => tryOnRequests.push({ request, signal: options.signal, resolve, reject })) };
}, () => ({ enabled: tryOnEnabled, model: 'gemini-nano-banana-2.1' }));
// Track lifecycle without retaining images, prompts or network diagnostics.
const liveObjectUrls = new Set<string>();
const createUrl = URL.createObjectURL.bind(URL); const revokeUrl = URL.revokeObjectURL.bind(URL);
URL.createObjectURL = blob => { const url = createUrl(blob); liveObjectUrls.add(url); return url; };
URL.revokeObjectURL = url => { liveObjectUrls.delete(url); revokeUrl(url); };
const routes = ['OUTFIT','OUTFIT','AVAILABILITY','RENAME','AVAILABILITY','REPLY','REPLY','WEATHER']; let routeIndex = 0; let nextRoute: string | undefined; let classified = false;
const client = (pending: Pending[]): OutfitClient => ({ prepare: async progress => { progress?.(1); },
  generate: (request, options, _ids, constraint) => constraint && 'enum' in constraint
    ? Promise.resolve({response:{inferenceSource:'on_device',text:()=>{classified=true;const route=nextRoute??routes[routeIndex++];nextRoute=undefined;return JSON.stringify(route);}}})
    : new Promise(resolve => {
      if (pending === plans) {
        if (!classified) { if (nextRoute) nextRoute = undefined; else routeIndex++; }
        classified = false;
      }
      pending.push({ request, signal: options.signal, constraint, resolve });
    }) });
const cloudPlans: Pending[] = [], cloudOutfits: Pending[] = [];
let cloudUnavailable = false;
let cloudPrepareFailure: CloudErrorCode | null = null;
let cloudGenerateFailure: CloudErrorCode | null = null;
const cloudFallback: CloudFallbackFactory = review => {
  const make = (pending: Pending[]): OutfitClient => ({
    prepare: async () => { if (cloudPrepareFailure) throw new CloudFallbackError(cloudPrepareFailure); if (cloudUnavailable) throw new Error('Synthetic unavailable cloud'); },
    generate: async (request, options, _ids, constraint) => {
      const approved = await review({ model: 'synthetic-cloud-model', request,
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 4096, responseJsonSchema: constraint as Record<string, unknown> } }, options.signal!);
      options.signal?.throwIfAborted();
      if (!approved) throw new CloudFallbackError('CLOUD_NOT_APPROVED');
      if (cloudGenerateFailure) throw new CloudFallbackError(cloudGenerateFailure);
      return new Promise(resolve => pending.push({request,signal:options.signal,constraint,resolve}));
    },
  });
  return {agent:createChatAgent(()=>make(cloudPlans),180_000,'in_cloud'),outfits:createOutfitService(()=>make(cloudOutfits),{expectedSource:'in_cloud',excludePersonalData:true})};
};
const photoRequests: { input: Parameters<PhotoTaggingService['analyzePhoto']>[0]; resolve: (value: Awaited<ReturnType<PhotoTaggingService['analyzePhoto']>>) => void }[] = [];
const weatherRequests: string[] = [];
let forecastOverride: { min: number; max: number } | null = null;
let failWeather = false; let failSave = false; let failWear = false; let holdWear = false;
let releaseWear: (() => void) | undefined;
const weather = createWeatherService(async input => {
  const url = new URL(String(input)); weatherRequests.push(url.href);
  if (failWeather) return new Response('', { status: 503 });
  const bangkok = { id: 1, name: 'Bangkok', country: 'Thailand', admin1: 'Bangkok', latitude: 13.75, longitude: 100.5, timezone: 'Asia/Bangkok' };
  return new Response(JSON.stringify(url.hostname.startsWith('geocoding')
    ? { results: url.searchParams.get('name') === 'Springfield' ? [{ ...bangkok, id: 2, name: 'Springfield', country: 'United States', admin1: 'Illinois' }, { ...bangkok, id: 3, name: 'Springfield', country: 'United States', admin1: 'Missouri' }] : [{ ...bangkok, id: 4, name: 'Bangkok Noi' }, bangkok, { ...bangkok, id: 5, name: 'Bangkok Yai' }] }
    : { timezone: 'Asia/Bangkok', hourly: {time:['2026-11-29T17:00','2026-11-30T17:00'],temperature_2m:forecastOverride ? [forecastOverride.min,forecastOverride.min] : [29,28],precipitation_probability:[5,35],weather_code:[1,61],wind_speed_10m:[8,10]}, daily: { time: ['2026-11-29', '2026-11-30'], temperature_2m_min: forecastOverride ? [forecastOverride.min,forecastOverride.min] : [24,25], temperature_2m_max: forecastOverride ? [forecastOverride.max,forecastOverride.max] : [31,32], precipitation_probability_max: [20,60], weather_code: [2,61], wind_speed_10m_max: [12,15] } }));
});
const controlled = new Proxy(repository, { get(target, key) {
  if (key === 'addReviewedGarment' && failSave) return async () => ({ ok: false, error: { code: 'QUOTA_EXCEEDED' } });
  if ((key === 'confirmWear' || key === 'finishWear' || key === 'saveRating') && failWear) return async () => ({ ok: false, error: { code: 'TRANSACTION_FAILED' } });
  if (key === 'confirmWear' && holdWear) return async (input: Parameters<typeof repository.confirmWear>[0]) => {
    await new Promise<void>(resolve => { releaseWear = resolve; });
    return repository.confirmWear(input);
  };
  const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
} });
Object.assign(window, { chatQA: { repository, plans, outfits, cloudPlans, cloudOutfits, cloudUnavailable(value: boolean) { cloudUnavailable = value; }, photoRequests, weatherRequests,
  cloudFailure(prepare: CloudErrorCode | null, generate: CloudErrorCode | null) { cloudPrepareFailure=prepare;cloudGenerateFailure=generate; },
  stylingRequests, tryOnRequests, liveObjectUrls,
  enableTryOn(value: boolean) { tryOnEnabled = value; }, tryOnCounts() { return { initialized: tryOnInitializations, attested }; },
  route(value: string) { nextRoute=value; },
  failWear(value: boolean) { failWear = value; }, holdWear(value: boolean) { holdWear = value; }, releaseWear() { releaseWear?.(); },
  forecast(min: number, max: number) { forecastOverride = { min, max }; },
  failWeather(value: boolean) { failWeather = value; }, failSave(value: boolean) { failSave = value; } } });
createRoot(document.getElementById('root')!).render(<StrictMode><AssistantWorkspace cloudFallback={new URLSearchParams(location.search).has('cloud') ? cloudFallback : undefined} repository={controlled}
  agent={createChatAgent(() => client(plans))} outfits={createOutfitService(() => client(outfits))}
  styling={createStylingService(() => client(stylingRequests))} tryOn={tryOn}
  photos={{ analyzePhoto: input => new Promise(resolve => photoRequests.push({ input, resolve })) }} weather={weather} /></StrictMode>);

import { beforeEach, expect, it, vi } from 'vitest';
const f=vi.hoisted(()=>({prepare:vi.fn(), generate:vi.fn(), token:vi.fn(), appCheck:vi.fn(), app:vi.fn(), apps:vi.fn<()=>{name:string}[]>(()=>[]), model:vi.fn(), config:true}));
vi.mock('../../src/ai/browserConfig.js',()=>({browserPhotoAIConfig:()=>f.config?{apiKey:'synthetic',authDomain:'synthetic',projectId:'synthetic',appId:'synthetic',siteKey:'synthetic',model:'synthetic-model'}:null,developmentAppCheckEnabled:()=>false}));
vi.mock('firebase/app',()=>({getApps:f.apps,initializeApp:f.app}));
vi.mock('firebase/app-check',()=>({getToken:f.token,initializeAppCheck:f.appCheck,ReCaptchaEnterpriseProvider:class{}}));
vi.mock('firebase/ai',async original=>({...await original<typeof import('firebase/ai')>(),getAI:()=>({}),getGenerativeModel:f.model}));
import type { ReviewCloudText } from '../../src/ai/cloudFallback.js';
let createCloudFallback: typeof import('../../src/ai/cloudFallback.js')['createCloudFallback'];
let createReviewedCloudClient: typeof import('../../src/ai/cloudFallback.js')['createReviewedCloudClient'];
import { cloudErrorMessages } from '../../src/ai/cloudErrors.js';
import { garment, ids } from '../contracts/fixtures.js';
import { afterEach } from 'vitest';
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const request={contents:[{role:'user' as const,parts:[{type:'text' as const,text:'Synthetic text only'}]}]};
beforeEach(async()=>{vi.resetModules();vi.clearAllMocks();({createCloudFallback,createReviewedCloudClient}=await import('../../src/ai/cloudFallback.js'));f.config=true;f.apps.mockReturnValue([]);vi.stubGlobal('navigator',{onLine:true});f.app.mockReturnValue({name:'synthetic'});f.appCheck.mockReturnValue({});f.token.mockResolvedValue({});f.generate.mockResolvedValue({response:{inferenceSource:'in_cloud',text:()=> '{}'}});f.model.mockReturnValue({generateContent:f.generate});});
it('does not initialize Firebase or contact Google before exact payload approval',async()=>{
  let decide!:(value:boolean)=>void; const review=vi.fn<ReviewCloudText>(()=>new Promise<boolean>(resolve=>{decide=resolve}));
  const c=createReviewedCloudClient({type:'object'},review);await c.prepare();
  expect(f.app).not.toHaveBeenCalled();const sent=c.generate(request,{});
  expect(review).toHaveBeenCalledTimes(1);expect(f.app).not.toHaveBeenCalled();expect(f.token).not.toHaveBeenCalled();
  const payload=review.mock.calls[0][0];decide(true);await sent;
  expect(f.token).toHaveBeenCalledTimes(1);expect(f.generate.mock.calls[0][0]).toEqual(payload.request);
  expect(f.model.mock.calls[0][1].inCloudParams.generationConfig).toEqual(payload.generationConfig);
});
it('declining approval sends nothing and a retry needs another approval',async()=>{
  const review=vi.fn(async()=>false);const c=createReviewedCloudClient({},review);await c.prepare();
  await expect(c.generate(request,{})).rejects.toThrow();await expect(c.generate(request,{})).rejects.toThrow();
  expect(review).toHaveBeenCalledTimes(2);expect(f.token).not.toHaveBeenCalled();expect(f.generate).not.toHaveBeenCalled();
});
it('cancellation while reviewing cannot send even if a late approval arrives',async()=>{
  const controller=new AbortController();const review=vi.fn(async()=>{controller.abort();return true});const c=createReviewedCloudClient({},review);
  await expect(c.generate(request,{signal:controller.signal})).rejects.toThrow();expect(f.app).not.toHaveBeenCalled();expect(f.generate).not.toHaveBeenCalled();
});
it.each(['offline','unconfigured','attestation'])('fails closed when %s',async mode=>{
  if(mode==='offline')vi.stubGlobal('navigator',{onLine:false});if(mode==='unconfigured')f.config=false;if(mode==='attestation')f.token.mockRejectedValue(new Error('attestation unavailable'));
  const c=createReviewedCloudClient({},async()=>true);await expect(c.generate(request,{})).rejects.toThrow();expect(f.generate).not.toHaveBeenCalled();
});

it('rejects accidental image payloads before review or initialization',async()=>{
  const review=vi.fn(async()=>true);const c=createReviewedCloudClient({},review);
  await expect(c.generate({contents:[{role:'user',parts:[{type:'inlineData',inlineData:{mimeType:'image/jpeg',data:'SYNTHETIC'}}]}]},{})).rejects.toMatchObject({code:'CLOUD_PAYLOAD_REJECTED'});
  expect(review).not.toHaveBeenCalled();expect(f.app).not.toHaveBeenCalled();expect(f.generate).not.toHaveBeenCalled();
});

it('recovers App Check when a named Firebase app already exists without the module cache', async () => {
  f.apps.mockReturnValue([{name:'wardrobe-text-fallback'}]);
  const review = vi.fn(async () => true);
  await createReviewedCloudClient({},review).generate(request,{});
  expect(f.app).not.toHaveBeenCalled();
  expect(f.appCheck).toHaveBeenCalledTimes(1);
  expect(f.token).toHaveBeenCalledTimes(1);
  expect(f.generate).toHaveBeenCalledTimes(1);
});

it.each([
  ['400 INVALID_ARGUMENT response schema', 'CLOUD_REQUEST_REJECTED'],
  ['403 PERMISSION_DENIED', 'CLOUD_ACCESS_DENIED'],
  ['429 RESOURCE_EXHAUSTED quota', 'CLOUD_QUOTA_EXCEEDED'],
  ['404 model not found', 'CLOUD_MODEL_UNAVAILABLE'],
  ['Failed to fetch', 'CLOUD_NETWORK_FAILED'],
] as const)('preserves a safe cloud diagnosis for %s through the chat planner', async (providerError, code) => {
  f.generate.mockRejectedValue(new Error(`${providerError} PRIVATE_PROMPT_AND_TOKEN`));
  const {agent}=createCloudFallback(async()=>true);
  const signal=new AbortController().signal;
  expect(await agent.prepare(signal)).toMatchObject({ok:true});
  const result=await agent.plan({turns:[{role:'user',text:'Suggest a comfortable outfit for tonight'}],garments:[garment(ids.top,'TOP')],context:{town:null,pending:null,selectedGarmentId:null},signal});
  expect(result).toEqual({ok:false,error:{code,message:cloudErrorMessages[code]}});
  expect(JSON.stringify(result)).not.toContain('PRIVATE_PROMPT_AND_TOKEN');
  expect(f.generate).toHaveBeenCalledTimes(1);
});

it('reports missing configuration from both cloud services before approval or initialization', async () => {
  f.config=false;
  const review=vi.fn(async()=>true);
  const cloud=createCloudFallback(review),signal=new AbortController().signal;
  const expected={ok:false,error:{code:'CLOUD_NOT_CONFIGURED',message:cloudErrorMessages.CLOUD_NOT_CONFIGURED}};
  expect(await cloud.agent.prepare(signal)).toEqual(expected);
  expect(await cloud.outfits.prepare({signal})).toEqual(expected);
  expect(review).not.toHaveBeenCalled();expect(f.app).not.toHaveBeenCalled();
});

it('distinguishes failed attestation from invalid model output without exposing raw errors', async () => {
  f.token.mockRejectedValueOnce(new Error('PRIVATE_DEBUG_TOKEN'));
  const c=createReviewedCloudClient({},async()=>true);
  await expect(c.generate(request,{})).rejects.toMatchObject({code:'CLOUD_ATTESTATION_FAILED',message:cloudErrorMessages.CLOUD_ATTESTATION_FAILED});
  expect(f.generate).not.toHaveBeenCalled();
});
it('does not send approved text when the shared cloud budget is exhausted', async () => {
  const previousRequests = Array(6).fill(Date.now() - 1_000);
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ cloud: previousRequests }), setItem: vi.fn() });
  const review = vi.fn(async () => true);
  await expect(createReviewedCloudClient({}, review).generate(request, {})).rejects.toThrow('Too many requests');
  expect(review).toHaveBeenCalledTimes(1); expect(f.generate).not.toHaveBeenCalled();
});

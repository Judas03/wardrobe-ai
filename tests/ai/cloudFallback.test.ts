import { beforeEach, expect, it, vi } from 'vitest';
const f=vi.hoisted(()=>({prepare:vi.fn(), generate:vi.fn(), token:vi.fn(), appCheck:vi.fn(), app:vi.fn(), model:vi.fn(), config:true}));
vi.mock('../../src/ai/browserConfig.js',()=>({browserPhotoAIConfig:()=>f.config?{apiKey:'synthetic',authDomain:'synthetic',projectId:'synthetic',appId:'synthetic',siteKey:'synthetic',model:'synthetic-model'}:null,developmentAppCheckEnabled:()=>false}));
vi.mock('firebase/app',()=>({getApps:()=>[],initializeApp:f.app}));
vi.mock('firebase/app-check',()=>({getToken:f.token,initializeAppCheck:f.appCheck,ReCaptchaEnterpriseProvider:class{}}));
vi.mock('firebase/ai',async original=>({...await original<typeof import('firebase/ai')>(),getAI:()=>({}),getGenerativeModel:f.model}));
import { createReviewedCloudClient, type ReviewCloudText } from '../../src/ai/cloudFallback.js';
const request={contents:[{role:'user' as const,parts:[{type:'text' as const,text:'Synthetic text only'}]}]};
beforeEach(()=>{vi.clearAllMocks();f.config=true;vi.stubGlobal('navigator',{onLine:true});f.app.mockReturnValue({name:'synthetic'});f.appCheck.mockReturnValue({});f.token.mockResolvedValue({});f.generate.mockResolvedValue({response:{inferenceSource:'in_cloud',text:()=> '{}'}});f.model.mockReturnValue({generateContent:f.generate});});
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
  await expect(c.generate({contents:[{role:'user',parts:[{type:'inlineData',inlineData:{mimeType:'image/jpeg',data:'SYNTHETIC'}}]}]},{})).rejects.toThrow('Only text');
  expect(review).not.toHaveBeenCalled();expect(f.app).not.toHaveBeenCalled();expect(f.generate).not.toHaveBeenCalled();
});

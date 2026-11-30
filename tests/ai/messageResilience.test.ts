import { describe, expect, it, vi } from 'vitest';
import { createChatAgent } from '../../src/ai/chatAgent.js';
import { explicitOutfitRequest, explicitWardrobeView, explicitOutfitAdjustment } from '../../src/ai/chatIntent.js';
import { continueOutfitFollowup, pendingOutfitRequest } from '../../src/ai/outfitFollowup.js';
import { groundedOutfitReason, practicalCandidates, outfitRequirements, meetsOutfitRequirements } from '../../src/ai/outfitQuality.js';
import type { OutfitClient } from '../../src/ai/outfitRecommendations.js';
import { garment, ids } from '../contracts/fixtures.js';
const signal = () => new AbortController().signal;
const context = { town: null, pending: null, selectedGarmentId: null };
const outfit = { action: 'OUTFIT', occasion: 'Rainy errands', preferences: null, day: 'TODAY', town: null, skipWeather: true };
function model(action: unknown, source = 'on_device') {
  const generate = vi.fn<OutfitClient['generate']>(async (_r, _o, _i, c) => ({response:{inferenceSource:source,text:()=>JSON.stringify(c && 'enum' in c ? (action as {action:string}).action : action)}}));
  return {generate, prepare:vi.fn(async()=>{})};
}
describe('current message semantics and fail-closed planning', () => {
  it.each([
    "can u suggest me from what's avaliable in my wardrobe?",
    'recommend something using my available clothes',
    'pick something from my closet',
    'suggest me a look for running errands in the rain',
    'I need an outfit for a first date',
    'What should I wear at 5c?',
  ])('handles an outfit request without wardrobe navigation or invented prose: %s', async text => {
    expect(explicitOutfitRequest(text)).toBe(true); expect(explicitWardrobeView(text)).toBe(false);
    const client=model(outfit); const agent=createChatAgent(()=>client,100);await agent.prepare(signal());
    expect(await agent.plan({turns:[{role:'user',text}],garments:[],context,signal:signal()})).toMatchObject({ok:true,value:{action:{action:'OUTFIT'}}});
    expect(client.generate).toHaveBeenCalledTimes(1);
    client.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({action:'REPLY',text:'Wear a waterproof jacket and boots.'})}});
    expect(await agent.plan({turns:[{role:'user',text}],garments:[],context,signal:signal()})).toMatchObject({ok:false});
  });
  it.each(['SHOW_WARDROBE','UNCERTAIN'])('rejects unsupported navigation and uncertainty: %s',async action=>{
    const client=model({action});const agent=createChatAgent(()=>client,100);await agent.prepare(signal());
    expect(await agent.plan({turns:[{role:'user',text:'could you help me decide?'}],garments:[],context,signal:signal()})).toMatchObject({ok:false});
  });
  it('preserves explicit wardrobe navigation',async()=>{
    const client=model({action:'SHOW_WARDROBE'});const agent=createChatAgent(()=>client,100);await agent.prepare(signal());
    expect(await agent.plan({turns:[{role:'user',text:'Open my wardrobe'}],garments:[],context,signal:signal()})).toMatchObject({ok:true,value:{action:{action:'SHOW_WARDROBE'}}});
  });
  it('uses one cloud interpretation call and verifies its source and action evidence',async()=>{
    const client=model({action:'SHOW_WARDROBE'},'in_cloud');const agent=createChatAgent(()=>client,100,'in_cloud');await agent.prepare(signal());
    const input={turns:[{role:'user' as const,text:'Open my wardrobe'}],garments:[garment(ids.top,'TOP')],context,signal:signal()};
    expect(await agent.plan(input)).toMatchObject({ok:true,value:{inferenceSource:'in_cloud'}});expect(client.generate).toHaveBeenCalledTimes(1);
    for(const action of [{action:'DELETE',garmentId:ids.top},{action:'RENAME',garmentId:ids.top,label:'new'},{action:'AVAILABILITY',garmentId:ids.top,status:'LAUNDRY'},{action:'REPLY',text:"I'm not sure what you mean."}]) {
      client.generate.mockResolvedValue({response:{inferenceSource:'in_cloud',text:()=>JSON.stringify(action)}});
      expect(await agent.plan(input)).toMatchObject({ok:false});
    }
    client.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({action:'SHOW_WARDROBE'})}});
    expect(await agent.plan(input)).toMatchObject({ok:false,error:{code:'UNVERIFIED_SOURCE'}});
  });
  it('resumes rainy errands from the screenshot instead of reviving the earlier cold walk',()=>{
    const text="can u suggest me from what's avaliable in my wardrobe?";
    const turns=[{role:'user' as const,text:'Winter walking at 5°C. What should I wear?'},{role:'assistant' as const,text:'A winter outfit',outfits:{output:{kind:'OUTFITS'}}},
      {role:'user' as const,text:'It’s raining today. Suggest an outfit for running errands.'},{role:'assistant' as const,text:'A waterproof jacket, jeans, boots and a scarf. Do you want a different outfit?'},{role:'user' as const,text}];
    const request=continueOutfitFollowup(text,pendingOutfitRequest(turns));
    expect(request?.occasion).toContain('errands');expect(request?.temperatureC).toBeUndefined();expect(request?.preferences).not.toContain('5°C');
    expect(outfitRequirements(request!)).toMatchObject({gym:false,rain:true,needsLayer:false});
  });
});
describe('activity and weather grounding',()=>{
  const piece=(category:Parameters<typeof garment>[1], label:string)=>({...garment(crypto.randomUUID(),category),label});
  it.each(['running errands','running some errands','errands in the rain','rainy shopping','walking to get groceries'])('treats %s as everyday activity',occasion=>expect(outfitRequirements({occasion}).gym).toBe(false));
  it('keeps actual running distinct',()=>expect(outfitRequirements({occasion:'Running 5km in the rain'})).toMatchObject({gym:true,rain:true}));
  it('allows a rain shell in warm rain and excludes an unrelated blazer',()=>{
    const rain=piece('LAYER','Black BLOCKTECH rain shell'),blazer=piece('LAYER','Navy lightweight blazer');
    expect(practicalCandidates([rain,blazer],{occasion:'Rainy errands',temperatureC:30})).toEqual([rain]);
  });
  it.each([-5,0,5,10])('requires saved insulation evidence for %s°C, not just a layer',temperatureC=>{
    const down=piece('LAYER','Hooded down jacket'),blazer=piece('LAYER','Navy AirSense blazer'),shell=piece('LAYER','Waterproof rain shell');
    expect(practicalCandidates([blazer,shell,down],{occasion:'Walking',temperatureC})).toEqual([down]);
    expect(meetsOutfitRequirements([piece('TOP','Cotton tee'),piece('BOTTOM','Jeans'),blazer],{occasion:'Walking',temperatureC})).toBe(false);
  });
  it('never adds imaginary glasses, scarves or waterproof boots in the outfit explanation',()=>{
    const pieces=[piece('TOP','Long-sleeve turtleneck'),piece('BOTTOM','Black chinos'),piece('LAYER','Down jacket'),piece('SHOES','Hiking boots')];
    const reason=groundedOutfitReason('Add glasses to make your profile better. Waterproof boots and scarf.',pieces,{occasion:'Walking',temperatureC:5});
    expect(reason).not.toMatch(/glasses|profile|waterproof|scarf/i);expect(reason).toContain('Down jacket');expect(reason).toContain('5°C');
  });
});

it.each(['Same but without the jacket','remove the coat from the outfit'])('preserves the cold requirement when the owner excludes a layer: %s', text => {
  expect(explicitOutfitAdjustment(text)).toBe(true);
  const down={...garment(ids.top,'LAYER'),label:'Down jacket'};
  const request={occasion:'Walking',temperatureC:5,preferences:text};
  expect(practicalCandidates([down],request)).toEqual([]);
  expect(meetsOutfitRequirements([garment(ids.bottom,'BOTTOM')],request)).toBe(false);
});
it('continues an unanswered request with available-only phrasing without opening the wardrobe',()=>{
  const text="just use what's available";
  const pending=pendingOutfitRequest([{role:'user',text:'Suggest an outfit for my first date'},{role:'user',text}]);
  expect(continueOutfitFollowup(text,pending)?.occasion).toContain('first date');
});

it.each(["don't delete my shirt",'How do I delete my shirt?','If I delete my shirt, what happens?','remove the jacket from the outfit',"don't rename my shirt",'How do I rename my shirt?'])('rejects edits inferred from a negation, hypothetical or styling request: %s',async text=>{
  const action=text.includes('rename')?{action:'RENAME',garmentId:ids.top,label:'Changed'}:{action:'DELETE',garmentId:ids.top};
  for(const source of ['on_device','in_cloud'] as const) {
    const client=model(action,source);const agent=createChatAgent(()=>client,100,source);await agent.prepare(signal());
    expect(await agent.plan({turns:[{role:'user',text}],garments:[garment(ids.top,'TOP')],context,signal:signal()})).toMatchObject({ok:false});
  }
});

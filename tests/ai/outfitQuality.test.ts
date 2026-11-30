import { expect, it } from 'vitest';
import { garment } from '../contracts/fixtures.js';
import { practicalCandidates, groundedOutfitReason } from '../../src/ai/outfitQuality.js';
import { selectOutfitGarments } from '../../src/ai/outfitRecommendations.js';
const piece=(category: Parameters<typeof garment>[1],label:string) => ({...garment(crypto.randomUUID(),category),label});
it.each(['gym workout','winter outing'])('excludes clearly unsuitable flip-flops for %s', occasion=>{
  const flip=piece('SHOES','Black and grey flip flops'), shoe=piece('SHOES','Running sneakers');
  expect(practicalCandidates([flip,shoe],{occasion})).toEqual([shoe]);
});
it('keeps a hoodie out of a hot beach outfit unless explicitly requested',()=>{
  const hoodie=piece('LAYER','Black hoodie');
  expect(practicalCandidates([hoodie],{occasion:'Beach'})).toEqual([]);
  expect(practicalCandidates([hoodie],{occasion:'Beach',preferences:'Use my hoodie'})).toEqual([hoodie]);
});
it('replaces an explanation that calls selected flip-flops sneakers with actual piece names',()=>{
  const flip=piece('SHOES','Black and grey flip flops');
  const reason=groundedOutfitReason('A tracksuit with sneakers. The sneakers offer a sporty feel.',[piece('TOP','Graphic tee'),flip]);
  expect(reason).toContain(flip.label); expect(reason).not.toContain('sneakers'); expect(reason).not.toContain('tracksuit');
  expect(groundedOutfitReason('Graphic tee and black flip flops.',[flip])).toBe('Graphic tee and black flip flops.');
});
it.each(['Gym workout','Beach','Winter'])('finds relevant pieces at the end of 5000 records, keeps all categories and stays bounded: %s',occasion=>{
  const old=Array.from({length:5000},(_,i)=>piece(i%2?'ACCESSORY':'TOP','Business formal '+i));
  const top=piece('TOP',occasion+' top'), bottom=piece('BOTTOM',occasion+' trousers'), shoes=piece('SHOES',occasion+' sneakers');
  const selected=selectOutfitGarments([...old,top,bottom,shoes],{occasion});
  expect(selected.length).toBeLessThanOrEqual(24);
  expect(selected.map(p=>p.id)).toEqual(expect.arrayContaining([top.id,bottom.id,shoes.id]));
});
it('never selects unavailable pieces even if they exactly match the request',()=>{
  const top=piece('TOP','Gym tank'),bottom=piece('BOTTOM','Gym shorts');
  const unavailable={...piece('SHOES','Gym sneakers'),availability:'LAUNDRY' as const};
  expect(selectOutfitGarments([top,bottom,unavailable],{occasion:'Gym'})).not.toContainEqual(unavailable);
});

// Regression fixtures mirror the reported temperature ranges; not live forecasts.
it.each([[7,17],[12,21]])('uses the daily low, requires a layer and excludes shorts/clogs for %s–%s °C',async(min,max)=>{
  const {outfitRequirements,meetsOutfitRequirements}=await import('../../src/ai/outfitQuality.js');
  const {createOutfitSelection}=await import('../../src/ai/outfitSelection.js');
  const weather={town:'Synthetic town',date:'2026-12-01',timezone:'Asia/Tokyo',temperatureMinC:min,temperatureMaxC:max,rainProbability:0,windKph:5,summary:'Clear',fetchedAt:'2026-11-30T00:00:00.000Z',source:'OPEN_METEO' as const};
  const request={occasion:'Tomorrow',weather};
  const top=piece('TOP','White T-shirt'),pants=piece('BOTTOM','Black trousers'),hoodie=piece('LAYER','Black hoodie'),shoes=piece('SHOES','White sneakers'),shorts=piece('BOTTOM','Grey shorts'),clogs=piece('SHOES','White clogs');
  expect(outfitRequirements(request)).toMatchObject({needsLayer:true,temperature:min});
  expect(practicalCandidates([top,pants,hoodie,shoes,shorts,clogs],request)).toEqual([top,pants,hoodie,shoes]);
  expect(meetsOutfitRequirements([top,pants,shoes],request)).toBe(false);
  expect(meetsOutfitRequirements([top,pants,shoes,hoodie],request)).toBe(true);
  const selection=createOutfitSelection({request,availableGarments:[top,pants,shoes,hoodie],recentWear:[],ratings:[]},false);
  const body=(selection.constraint.anyOf[0].properties.outfits!.items.anyOf[0] as {required:string[]});
  expect(body.required).toContain('layer');
  expect(selection.decode({kind:'OUTFITS',outfits:[{top:'G1',bottom:'G2',shoes:'G3',reason:'Light combination'}]})).toBeNull();
  expect(selection.decode({kind:'OUTFITS',outfits:[{top:'G1',bottom:'G2',shoes:'G3',layer:'G4',reason:'Layered option'}]})).not.toBeNull();
  expect(outfitRequirements({...request,weather:{...weather,localTime:'14:00',temperatureC:22}})).toMatchObject({needsLayer:false,temperature:22});
});
it('business dinner excludes the reported lounge outfit even when all pieces are tagged casual',()=>{
  const shirt=piece('TOP','Blue button-up shirt'),trousers=piece('BOTTOM','Tailored trousers'),loafers=piece('SHOES','Black loafers');
  const bad=[piece('TOP','White and green t-shirt'),piece('BOTTOM','Grey shorts'),piece('BOTTOM','Black track pants'),piece('BOTTOM','swear pant'),piece('SHOES','Running sneakers')];
  expect(practicalCandidates([...bad,shirt,trousers,loafers],{occasion:'Dinner with my business partner'})).toEqual([shirt,trousers,loafers]);
  // Owner's unabridged words still drive policy if the planner generalizes.
  expect(practicalCandidates(bad,{occasion:'Dinner',preferences:'Current request: dinner with my business partner'})).toEqual([]);
});
it('does not remove winter layers because the selected city has a hot forecast; flags the conflicting destination',async()=>{
  const {outfitRequirements}=await import('../../src/ai/outfitQuality.js');
  expect(outfitRequirements({occasion:'Winter outfit',temperatureC:30})).toMatchObject({needsLayer:true,hot:false,weatherConflict:true});
});

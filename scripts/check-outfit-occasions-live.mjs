import assert from 'node:assert/strict';
// Invoked inside the existing disposable real-model browser runner. Synthetic records only.
export async function checkOccasions({b,ask,records,passed,evidence}) {
  await b.evaluate(`new Promise((resolve,reject)=>{
    const o=indexedDB.open('wardrobe-ai-v1');o.onerror=()=>reject(o.error);
    o.onsuccess=()=>{const db=o.result;const tx=db.transaction('garments','readwrite');const store=tx.objectStore('garments');const read=store.getAll();
      read.onsuccess=()=>{const base=read.result;const groups=[['Gym running athletic','sportswear'],['Beach summer casual','casual'],['Winter knit warm','casual']];
        for(let i=0;i<495;i++){const original=base[i%base.length];const [name,style]=groups[i%3];store.add({...original,id:crypto.randomUUID(),label:name+' '+original.tags.category+' '+i,tags:{...original.tags,styles:[style],occasionHints:[name]}});}
      };tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>reject(tx.error);
    };
  })`);
  await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
  assert.equal((await records()).length,500);
  const before=await records(); evidence.occasionTimings=[];
  for(const message of ['can i get the outfit for gym tomorrow? Skip weather.','can i get beach outfit for tomorrow? Skip weather.','can i get a winter outfit? Skip weather.']) {
    const oldCards=await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`);
    const oldCalls=await b.evaluate(`qaActions.length`);
    const start=Date.now(); await ask(message); const elapsedMs=Date.now()-start;
    const delta=await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`)-oldCards;
    const calls=await b.evaluate(`qaActions.slice(${oldCalls})`);
    const state=await b.evaluate(`({error:document.querySelector('.chat-error')?.textContent,last:[...document.querySelectorAll('.chat-message.assistant .message-text')].at(-1)?.textContent})`);
    evidence.occasionTimings.push({message,elapsedMs,calls,delta,state});
    assert(delta>=1&&delta<=3,JSON.stringify({message,delta,calls,state}));
    assert.equal(calls.length,2,'One argument extraction and one outfit selection, no classification pass');
    assert(await b.evaluate(`document.querySelector('.stylist-settings').textContent.includes('source: on_device')`));
    assert.deepEqual(await records(),before,'Suggestions never modify clothes');
    passed(message+' produces 1–3 real on-device suggestions from 500 synthetic clothes in '+elapsedMs+' ms');
  }
}

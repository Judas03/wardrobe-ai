import assert from 'node:assert/strict';

// Real production model, synthetic wardrobe and a deliberately seeded legacy
// clarification. This does not claim the model authored that initial question.
export async function checkUnderstanding({ b, ask, records, passed, mentionsOnly = false }) {
  const before = await records();
  const pants = before.find(item => item.tags.category === 'BOTTOM');
  const source = `document.querySelector('.stylist-settings').textContent.includes('source: on_device')`;
  let followupOkay = true;
  if (!mentionsOnly) {
  const request = { occasion: 'Casual lunch', preferences: 'Choose from the owned available clothes.' };
  const messages = [
    { id: crypto.randomUUID(), role: 'user', text: 'Help me choose an outfit for lunch. Skip weather.' },
    { id: crypto.randomUUID(), role: 'assistant', text: `Only ${pants.label} is available for trousers. Is that okay?`, outfitFollowup: request },
  ];
  await b.evaluate(`localStorage.setItem('wardrobe-active-chat-v1',${JSON.stringify(JSON.stringify({schemaVersion:1,messages}))})`);
  await b.reload(); await b.until(`!!document.querySelector('.chat-messages')`);
  await b.evaluate(`(()=>{window.understandingActions=[];const create=LanguageModel.create.bind(LanguageModel);LanguageModel.create=async options=>{const session=await create(options);const prompt=session.prompt.bind(session);session.prompt=async(...args)=>{const result=await prompt(...args);let parsed;try{parsed=JSON.parse(result)}catch{};window.understandingActions.push({route:typeof parsed==='string'?parsed:undefined,action:parsed?.action,kind:parsed?.kind});return result};return session}})()`);
  await ask("just use what's avaliable");
  assert(await b.evaluate(`!!document.querySelector('.chat-outfit-card')&&${source}`),'Reported reply generates a real validated local outfit');
  assert.deepEqual(await records(),before);
  assert(!await b.evaluate(`!!document.querySelector('.chat-confirmation')`));
  passed('Exact reported reply continues a seeded legacy outfit clarification through real on-device outfit inference; complete suggestions leave every wardrobe record unchanged');

  const count=await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`);
  await ask('same but more casual, skip weather');
  followupOkay=await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length>${count}&&${source}`);
  if (!followupOkay) console.log('Synthetic follow-up diagnostics: '+JSON.stringify(await b.evaluate(`({actions:window.understandingActions,error:document.querySelector('.chat-error')?.textContent,lastAssistant:[...document.querySelectorAll('.chat-message.assistant .message-text')].at(-1)?.textContent})`)));
  assert.deepEqual(await records(),before);
  if (followupOkay) passed('Real local classifier and argument extraction understand same but more casual as an outfit follow-up');

  }
  async function mention(prefix, suffix) {
    await b.set('.chat-composer textarea',prefix+'@');
    await b.until(`document.querySelectorAll('.clothing-mentions [role=option]').length===${before.length}`);
    const option=before.findIndex(item=>item.id===pants.id);
    await b.evaluate(`document.querySelectorAll('.clothing-mentions [role=option]')[${option}].click()`);
    const text=await b.evaluate(`document.querySelector('.chat-composer textarea').value`);
    await b.set('.chat-composer textarea',text+suffix); await ask();
  }
  await mention('Put ','in the laundry');
  assert(await b.evaluate(`!!document.querySelector('.chat-confirmation')&&${source}`),'Mentioned status request opens real local review');
  assert((await b.evaluate(`document.querySelector('.chat-confirmation').textContent`)).toLowerCase().includes(pants.label.toLowerCase()));
  assert.deepEqual(await records(),before);
  await b.click('Confirm'); await b.until(`!document.querySelector('.chat-working')&&!document.querySelector('.chat-confirmation')`);
  const changed=await records();
  assert.equal(changed.find(item=>item.id===pants.id).availability,'LAUNDRY');
  assert.deepEqual(changed.filter(item=>item.id!==pants.id),before.filter(item=>item.id!==pants.id));
  passed('Real local @ status request targets the selected trousers; only owner confirmation changes them and every other piece remains unchanged');

  await mention('','is avaliable now');
  assert(await b.evaluate(`!!document.querySelector('.chat-confirmation')&&${source}`),'Misspelled available opens a real local status review');
  assert((await b.evaluate(`document.querySelector('.chat-confirmation').textContent`)).includes('ready to wear'));
  assert.deepEqual(await records(),changed);
  await b.click('Confirm'); await b.until(`!document.querySelector('.chat-working')&&!document.querySelector('.chat-confirmation')`);
  const available=await records();
  assert.equal(available.find(item=>item.id===pants.id).availability,'AVAILABLE');
  assert.deepEqual(available.filter(item=>item.id!==pants.id),before.filter(item=>item.id!==pants.id));
  passed('Real local @ is avaliable now opens the exact-piece AVAILABLE review and changes only that piece after confirmation');

  await mention('Rename ','to Weekend trousers');
  assert(await b.evaluate(`!!document.querySelector('.chat-confirmation')&&${source}`),'Mentioned rename opens real local review');
  assert.deepEqual(await records(),available);
  await b.click('Confirm'); await b.until(`!document.querySelector('.chat-working')&&!document.querySelector('.chat-confirmation')`);
  const renamed=await records();
  assert.equal(renamed.find(item=>item.id===pants.id).label,'Weekend trousers');
  assert.deepEqual(renamed.filter(item=>item.id!==pants.id),before.filter(item=>item.id!==pants.id));
  assert.equal(b.external.size,0); assert.deepEqual(b.exceptions,[]);
  passed('Real local @ rename uses the same exact piece and confirmation; no external page requests or uncaught browser exceptions');
  assert(followupOkay,'Short style follow-up retains the outfit context');
}

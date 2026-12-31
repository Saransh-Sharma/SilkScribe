/** Run with Node + Playwright. Serve release 99a5775 at BASE_URL, with fictional fixture files intact. */
import {chromium,webkit} from 'playwright';
import {writeFileSync,renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const out=fileURLToPath(new URL('./',import.meta.url))
const site='https://saransh-sharma.github.io/SilkScribe/', host=process.env.BASE_URL??'http://127.0.0.1:15382';
const ws=host+'/playwright/workspace-fixture.html?', presentation=host+'/playwright/presentation-fixture.html?';
const runs=[];
const browser=await (process.env.WEBKIT?webkit:chromium).launch()
async function run(id,route,fn,opts={}){
 const [width,height]=opts.size??[1360,920]; const theme=opts.theme??'light',motion=opts.motion??'reduce';
 const ctx=await browser.newContext({viewport:{width,height},colorScheme:theme,reducedMotion:motion,javaScriptEnabled:opts.js!==false,hasTouch:!!opts.touch, ...(opts.video?{recordVideo:{dir:out,size:{width,height}}}:{})});
 if(!route.startsWith(site)) await ctx.route(/@fontsource\/[a-z-]+\/files\/[\w.-]+\.woff2?$/,r=>r.fulfill({path:'node_modules/@fontsource/'+r.request().url().split('@fontsource/').at(-1)}))
 const p=await ctx.newPage(); const log={id,route,width,height,theme,motion,browser:browser.browserType().name(),observations:[],errors:[]};runs.push(log);
 p.setDefaultTimeout(4500); const report=(k,v)=>{log.observations.push([k,v]);console.log(id,k,JSON.stringify(v).slice(0,450))};
 p.on('pageerror',e=>log.errors.push(e.message.substring(0,150))); p.on('response',r=>{if(r.status()>=400)log.errors.push([r.status(),r.url().split('?')[0]])})
 const snap=async (name,ms=300)=>{await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(ms); await p.screenshot({path:out+name+'.jpg',quality:90,animations:'disabled'}); report(name, await p.evaluate(()=>{
 let focus=document.activeElement;let buttons=[...document.querySelectorAll('button:enabled,a[href]')].filter(x=>x.getBoundingClientRect().width>0);
 let small=buttons.filter(b=>{let r=b.getBoundingClientRect();return Math.min(r.width,r.height)<24});
 let unnamed=buttons.filter(b=>!b.matches('[aria-label],[title],[aria-labelledby]')&&!b.textContent.trim()&&!b.querySelector('img[alt]'));
 return {title:document.querySelector('h1,h2')?.innerText,scrollExcess:document.documentElement.scrollWidth-innerWidth,focus:focus===document.body?'body':focus.ariaLabel||focus?.innerText?.slice(0,45)||focus?.tagName,targets:buttons.length,under24:small.length,unnamedCandidates:unnamed.length}}))}
 const btn=(name,exact=true)=>p.getByRole('button',{name,exact}).first(),click=(name,exact)=>btn(name,exact).click(),sleep=ms=>p.waitForTimeout(ms);
 try{await p.goto(route.startsWith('http')?route:ws+route,{waitUntil:'domcontentloaded',timeout:30000});await (route.includes('view=overlay')?p.getByRole('status').first():p.locator('body').filter({hasText:/\S/})).waitFor({timeout:6000});await fn({p,snap,btn,click,sleep,report})}catch(e){log.error=e.message.slice(0,420); console.log(id,log.error)}
 const video=p.video(); await ctx.close();if(video)renameSync(await video.path(),out+id+'.webm')
}
const result=async name=>{writeFileSync(out+name+'.json',JSON.stringify(runs,null,2)+'\n');await browser.close()}
const mode=process.argv[2]
if(mode==='site'){
 await Promise.all([[375,812],[1360,920]].map(size=>run('site'+size[0],site,async({p,snap,btn,click,report,sleep})=>{
 const version=size[0]===375?'mobile':'desktop'
 await p.getByRole('heading',{level:1}).first().waitFor()
 await snap('site-'+version,700);
 report('downloads',await p.locator('a[href$=".dmg"]').evaluateAll(links=>links.map(l=>l.href)));
 report('payload',await p.evaluate(()=>performance.getEntriesByType('resource').reduce((s,e)=>s+e.transferSize,0)));
 await click(/Budget approval/);await p.locator('.evidence blockquote').scrollIntoViewIfNeeded()
 report('budget',await p.locator('.evidence blockquote').innerText());await snap('budget-'+version)
 await click('Transcript');await click(/Sam.*revised plan/);await click('Follow-up'); report('draft',await p.locator('.passages').innerText())
 await p.goto(site+'support/#install');await p.locator('#install').waitFor(); await snap('install-'+version,720);report('install',await p.locator('#install').innerText())
 await p.goto(site+'privacy/#screen');await p.locator('#screen').waitFor();report('privacy',await p.locator('#screen').innerText());await snap('privacy-'+version,630)
 },{size,touch:size[0]===375})));
 await run('static',site,async({p,report})=>{report('no-js-downloads',await p.locator('a[href$=".dmg"]').count())},{js:false})
 await result('site-checks')
}
const grant=(p,flags={})=>p.evaluate(flags=>{Object.assign(document.body.dataset,{granted:'yes'},flags);window.dispatchEvent(new Event('focus'))},flags);
const route='startup=returning&dictation=ready&calendar';
if(mode==='intro'){
 await Promise.all([[1360,920],[820,640]].map(size=>run('first'+size[0],'startup=fresh&empty=1&dictation=ready&fn', async({p,snap,click,report,sleep})=>{
 let wide=size[0]===1360,suffix=wide?'':'-compact'
 await p.getByText('Try voice typing',{exact:true}).first().waitFor(); await snap('welcome'+suffix);report('welcome',await p.locator('body').innerText());
 await p.keyboard.press('Tab');report('first-tab',await p.evaluate(()=>document.activeElement.innerText.slice(0,60)));
 await click('Try voice typing');await p.getByText('Let your Mac listen.').waitFor();await snap('setup'+suffix)
 await click(/Accessibility/);await snap('access'+suffix); await grant(p,{failKeys:'yes'});await p.getByText('Choose your key.').waitFor();await snap('conflict'+suffix);
 await p.evaluate(()=>{delete document.body.dataset.failKeys;window.dispatchEvent(new Event('focus'))});await p.locator('#ml-field').waitFor(); await snap('practice'+suffix);
 await click('Home');await snap('empty'+suffix)
 },{size,theme:size[0]===820?'dark':'light'})))
 await Promise.all([[1360,920],[820,640]].map(size=>run('ready'+size[0],route+'&theme='+(size[0]===820?'dark':'light'),async({p,snap,click,sleep,report})=>{
 let suffix=size[0]===820?'-compact':''
 await p.getByRole('heading',{name:'Coming up'}).waitFor(); await grant(p);await snap('home'+suffix,650);await click('Voice typing');await snap('voice'+suffix,550);await click('Try your shortcut');await snap('shortcut'+suffix);await click('Toggle sidebar');await snap('collapsed'+suffix); await click('Toggle sidebar'); await click('Settings');await snap('settings'+suffix);
 },{size,theme:size[0]===820?'dark':'light'})))
 await result('first-checks')
}
if(mode==='meeting'){
 for(const flag of ['noMac','deniedCapture','silentMic&noMac','startFails','']){
 await Promise.all([[1360,920],[820,640]].map(size=>run('record'+size[0]+flag,(flag==='noMac'?'dictation=ready':route)+'&'+flag+'&theme='+(size[0]===820?'dark':'light'),async({p,snap,click,sleep,report,btn})=>{
 let suffix=size[0]===820?'-compact':''
 await p.getByRole('heading',{name:'Coming up'}).waitFor(); await grant(p);await sleep(500)
 if(flag==='noMac'){await click('Record meeting');await snap('mic-only'+suffix);await click('Record mic only');await snap('single'+suffix); return}
 await click('New note');const pad=p.getByRole('textbox',{name:'Your notes'});await pad.fill('Confirm who is sending the plan by Thursday.');await sleep(400)
 if(flag==='deniedCapture'){await click('Set up recording');await snap('denied'+suffix);await click('Allow microphone');await snap('repair'+suffix);return}
 if(!flag)await snap('note'+suffix);
 await click('Record this meeting');if(flag==='startFails'){await snap('failed'+suffix);return}
 await p.locator('.ws-recording-bar').waitFor();await snap((flag?'silence':'record')+suffix);report('bar',await p.locator('.ws-recording-bar').innerText());
 await click('Pause');await snap('pause'+suffix);await click('Resume');await sleep(400);await click('Stop and save audio');await snap((flag?'saved':'stop-pending')+suffix,800);report('afterStop',(await p.locator('body').innerText()).slice(-900));
 },{size,theme:size[0]===820?'dark':'light'})))}
 await result('meeting-checks')
}
if(mode==='examples'){
 await Promise.all([[1360,920],[820,640]].map(size=>run('practice'+size[0],'dictation=ready&clipboard&theme='+(size[0]===820?'dark':'light'),async({p,snap,click,sleep,report,btn})=>{
 let s=size[0]===820?'-compact':''
 await click('Voice typing');await click('Try your shortcut')
 const pad=p.locator('#ml-field');const phase=async detail=>{await p.evaluate(detail=>window.dispatchEvent(new CustomEvent('practice-fixture',{detail})),detail);await sleep(200)}
 await pad.fill('Monday works.');await click('Shortcut & mic');await click('Done');report('typed draft after settings',await pad.inputValue())
 await phase('recording');await phase('locked');await phase('success');await p.getByText(/No text arrived/).waitFor();await snap('missed'+s);
 await pad.focus();await phase('recording');await phase('transcribing');await pad.fill('Monday works. I will send the plan by Thursday.');await phase('success')
 await p.getByRole('textbox',{name:'Your postcard'}).waitFor();await snap('postcard'+s)
 await click('Illustrated lessons');await snap('guide'+s);await p.locator('.lessons button').first().click();await snap('lesson'+s)
 },{size,theme:size[0]===820?'dark':'light'})))
 await Promise.all([[1360,920],[820,640]].map(size=>run('demo'+size[0],'startup=fresh&empty=1&dictation=ready&fn',async({p,snap,click,sleep,report,btn})=>{
 const s=size[0]===820?'-compact':''
 await click('Explore a meeting');await p.locator('.active .who').waitFor()
 await sleep(620);if(await btn('Pause').count())await click('Pause');await sleep(350);if(await btn('Play').count())await click('Play')
 await p.locator('.seek button').nth(1).click();await snap('demo'+s);await click('Skip to questions');await snap('questions'+s);
 let visited=[];for(let i=0;i<4;i++){await p.locator('.questions button').nth(i).click();for(const source of await p.locator('.citation').all()){
 await source.click();await p.locator('.quote mark').first().waitFor();visited.push(await p.locator('.quote mark').first().innerText());if(visited.length===1)await snap('proof'+s)
 }await click('Ask another')}
 report('six citations',visited)
 await click('Finish');await p.getByRole('heading',{name:'Coming up'}).waitFor();report('after sample',await p.evaluate(()=>({welcomed:localStorage.getItem('welcome'),prompts:document.body.dataset.requested??0,privacy:document.body.dataset.privacy??0})))
 await p.reload();await p.getByRole('heading',{name:'Coming up'}).waitFor();await snap('relaunch'+s);report('empty-state-action',await btn('Start a private note').boundingBox());
 },{size,theme:size[0]===820?'dark':'light',motion:size[0]===1360?'no-preference':'reduce',video:size[0]===1360})))
 await result('example-checks')
}
if(mode==='overlay'){
 const overlays={listening:'recording&partial=Monday%20works',locked:'recording&locked=1',quiet:'recording&silent=1',transcribing:'transcribing',inserted:'success&text=Monday%20works.%20I%20will%20send%20the%20plan%20by%20Thursday.',cancelled:'cancelled',copied:'error&code=pasteCopied',miss:'error&code=pasteFailed',cleanup:'success&code=cleanupSkipped&text=Monday%20works.'}
 for(const theme of ['light','dark']){
 const suffix=theme==='light'?'':'-dark';let opts={theme,motion:theme==='light'?'no-preference':'reduce'}
 await Promise.all(Object.entries(overlays).map(([id,params])=>run(id+suffix,presentation+'view=overlay&theme='+theme+'&state='+params,async({p,snap,report})=>{
 await snap('fn-'+id+suffix,380);report('overlay',await p.locator('body').innerText())
 },{...opts,size:[400,116]})))
 for(const group of [['recording','gated','paused','silent'],['error','reminder','prompt','behind']])await Promise.all(group.map(state=>run('orb-'+state+suffix,presentation+'view=meeting-orb&mode=expanded&theme='+theme+'&state='+state,async({p,snap,report})=>{
 await p.locator('.orb-card').waitFor();await snap('orb-'+state+suffix);report('card',await p.locator('.orb-card').innerText())
 },{...opts,size:[416,552]})))}
 await result('overlay-checks')
}
if(mode==='review'){
 for(const size of [[1360,920],[820,640]]){
 const suffix=size[0]===820?'-compact':'',theme=suffix?'dark':'light';const color='&theme='+theme
 const options={size,theme}
 await Promise.all([
 run('return'+size[0],route+color,async({p,click,btn,snap,report,sleep})=>{
 await p.getByRole('heading',{name:'Coming up'}).waitFor();await grant(p);await sleep(520);
 const bar=p.locator('.ss-quick-search');await bar.click();const find=p.getByRole('combobox',{name:'Quick search'});await find.press('Escape');report('search restored',await bar.evaluate(el=>el===document.activeElement));await p.keyboard.press('Meta+j');await find.fill('Product design');await p.getByRole('option',{name:/Product design review/}).first().waitFor();await snap('search'+suffix);await find.press('Enter');await p.locator('.ws-transcript').waitFor()
 await snap('read'+suffix);await p.getByRole('tab',{name:'Transcript',exact:true}).click();await snap('transcript'+suffix);
 await p.getByRole('tab',{name:'Speakers',exact:true}).click();await snap('speakers'+suffix)
 await click('Back');await click('Library');await snap('library'+suffix)
 await click('Recipes');await snap('recipes'+suffix);await click('Chat');await snap('chat'+suffix);await click('Settings');
 for(let title of ['Dictation','AI writing','Dictionary','Meetings & notes','Audio','Engines','Privacy & storage']){
 const tab=p.getByRole('tab',{name:title,exact:true});await tab.focus();await p.keyboard.press('Enter');await snap('prefs-'+title.split(' ')[0].toLowerCase()+suffix)
 }
 },options),
 run('sources'+size[0],'reviewSources=1&firstPerson'+color,async({p,click,snap,report,btn,sleep})=>{
 await p.getByText('Product design review',{exact:true}).click();const review=p.locator('.ws-source-review');await review.locator('summary').click();await snap('uncertain'+suffix);await click('Keep transcript');await click('Edit transcript');let field=p.getByRole('textbox',{name:'Transcript at 0:09'});report('focus in correction',await field.evaluate(e=>e===document.activeElement));await field.fill('The demo is conditional on security approval.');await snap('correction'+suffix,750)
 await p.getByRole('tab',{name:'Notes',exact:true}).click();let note=p.getByRole('textbox',{name:'Your notes'});await note.fill('Private marker ORCHARD');await click('Export');await p.getByRole('option',{name:'MD',exact:true}).click();
 let dialog=p.getByRole('dialog',{name:'Export personal archive'});await dialog.locator('pre').waitFor();report('private default', (await dialog.locator('pre').innerText()).includes('ORCHARD'));await snap('export'+suffix);
 await dialog.getByRole('checkbox',{name:'Notes',exact:true}).check();await sleep(290);report('private opt-in',(await dialog.locator('pre').innerText()).includes('ORCHARD'));await click('Cancel');
 await p.goto(ws+'firstPerson'+color);await p.getByText('Product design review',{exact:true}).click();await p.getByRole('tab',{name:'Notes',exact:true}).click()
 const panel=p.getByRole('region',{name:'Write from this meeting'});await panel.getByRole('button',{name:'Write',exact:true}).click();await panel.locator('.ss-envelope').scrollIntoViewIfNeeded();await snap('draft'+suffix)
 },options),
 run('engines'+size[0],'resuming'+color,async({p,click,report,snap})=>{
 await click('Record meeting');await p.locator('.capture-options>summary').click();await click('Hinglish · Flex');await p.locator('.mixed-setup').scrollIntoViewIfNeeded();await snap('mixed'+suffix);await click('Settings');await p.getByRole('tab',{name:'Engines',exact:true}).click();await p.locator('.ws-pack').filter({hasText:'indic-flex'}).scrollIntoViewIfNeeded();await snap('resume'+suffix)
 },options)
 ])
 }
 await result('review-checks')
}
if(mode==='recovery'){
 for(const state of ['slow','failed']){
 const size=state==='slow'?[1360,920]:[820,640];
 await run('write'+size[0],'startup='+state+'&empty=1&dictation=setup&deniedCapture',async({p,click,snap,btn,report,sleep})=>{
 await btn('Open Home').press('Enter');await click('New note');let pad=p.getByRole('textbox',{name:'Your notes'});await pad.fill('Ask Sam when the plan will be ready.');await sleep(690);await click('Back');await p.getByText('Untitled meeting',{exact:true}).first().click(); report('reopened',await pad.inputValue());report('prompt',await p.evaluate(()=>document.body.dataset.requested??'none'));await snap('private-'+state)
 },{size})
 }
 await run('sample','startup=returning&empty=1&dictation=setup&deniedCapture',async({p,click,snap,btn,report})=>{
 await click('Create sample meeting');await p.getByText(/move the launch from Friday to Monday/i).first().waitFor();await snap('sample');report('text',await p.locator('.ws-transcript').innerText());report('players',await p.locator('.ws-player').count());
 })
 await run('import','deniedCapture',async({p,click,snap,sleep,report})=>{
 await p.evaluate(()=>localStorage.setItem('workspace-pending-files',JSON.stringify(['/fixtures/pending.wav'])));await p.reload();await click('Import audio');await snap('import');report('import',await p.locator('body').innerText())
 },{size:[820,640]})
 await run('motion','dictation=ready&clipboard',async({p,click,sleep,report})=>{
 await click('Voice typing');await click('Try your shortcut');const pad=p.locator('#ml-field');await pad.focus();await sleep(480);const phase=async detail=>{await p.evaluate(detail=>window.dispatchEvent(new CustomEvent('practice-fixture',{detail})),detail);await sleep(750)};await phase('recording');await phase('transcribing');await pad.fill('Monday works.');await phase('success');await sleep(800);await click('Watch 15-second demo');await sleep(360);await click('Skip to questions');await sleep(300);await click('Finish');await sleep(950);report('settled',await p.getByRole('heading',{name:'Coming up'}).isVisible())
 },{size:[820,640],motion:'no-preference',video:true})
 await result('recovery-checks')
}
if(mode==='access'){
 const {default:sharp}=await import('sharp')
 for(const theme of ['light','dark']){
 await run('orb-'+theme,presentation+'view=meeting-orb&mode=expanded&state=gated&theme='+theme,async({p,report,sleep})=>{
 const text=p.locator('.orb-source-label').last();await text.waitFor();await sleep(700)
 const style=await text.evaluate(el=>({size:getComputedStyle(el).fontSize,color:getComputedStyle(el).color})),rect=await text.boundingBox();
 const col=style.color.match(/[\d.]+/g).map(Number)
 const {data,info}=await sharp(await p.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true})
 const offset=3*(Math.floor(rect.y+rect.height/2)*info.width+Math.floor(rect.x+rect.width-6));
 const bg=Array.from(data.slice(offset,offset+3)),ink=bg.map((v,i)=>Math.round(col[i]*col[3]+(1-col[3])*v));
 const lum=a=>a.reduce((s,x,i)=>s+[.2126,.7152,.0722][i]*(x/255<=.04045?x/255/12.92:((x/255+.055)/1.055)**2.4),0);
 const ratio=(lum(ink)+.05)/(lum(bg)+.05)
 report('computer audio contrast, local background sampled at label right', {style,bg,ink,ratio:Math.max(ratio,1/ratio).toFixed(2)})
 },{theme,size:[416,552]})
 }
 await run('privacy','dictation=ready',async({p,click,report,snap,sleep})=>{
 await click('Settings');await p.getByRole('tab',{name:'Privacy & storage'}).click()
 const toggle=p.getByRole('switch',{name:'Let AI apps read your library'});await toggle.press('Space');await sleep(400);report('external access',await toggle.isChecked());report('sidebar',await p.locator('.ws-sidebar').innerText())
 await p.getByRole('tab',{name:'Privacy & storage'}).scrollIntoViewIfNeeded();await snap('access-enabled');await toggle.press('Space');await sleep(300);report('external access after reset',await toggle.isChecked())
 })
 await run('compact-keys','startup=fresh&empty=1&dictation=ready',async({p,click,report,snap,btn,sleep})=>{
 await click('Try voice typing');await btn('Allow microphone').waitFor();let path=[];
 for(let i=0;i<32;i++){
 await p.keyboard.press('Tab');const next=await p.evaluate(()=>{const el=document.activeElement;return el.ariaLabel||el.title||el.innerText?.trim().slice(0,50)||el.tagName}); path.push(next);if(/Allow microphone/.test(next))break
 }report('Tab sequence from entering voice setup',path)
 },{size:[820,640]})
 await run('toggle','startup=returning&dictation=ready&calendar',async({p,report,snap,btn,click,sleep})=>{
 await p.getByRole('heading',{name:'Coming up'}).waitFor(); await grant(p);await sleep(600)
 await click('New note');await click('Record this meeting');await btn('Pause').focus();await p.keyboard.press('Space');await btn('Resume').waitFor();await sleep(460);report('focus after pause',await p.evaluate(()=>document.activeElement.tagName+' '+document.activeElement.innerText.slice(0,15)))
 await p.keyboard.press('Tab');report('next tab',await p.evaluate(()=>document.activeElement.ariaLabel||document.activeElement.innerText.slice(0,35)))
 await click('Resume');await sleep(320);await click('Stop and save audio');await sleep(450)
 },{size:[820,640],motion:'no-preference',video:true})
 await result('access-checks')
}

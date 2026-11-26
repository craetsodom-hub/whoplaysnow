import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {channelPages,channelPageHtml,channelPath} from '../lib/channel-pages';
import {buildSitemaps,sitemapIndex,urlset} from '../lib/sitemaps';
import {assignEventPaths} from '../public/event-routes.js';

const now=Date.parse('2026-11-02T12:00:00Z'),DAY=86400000;
const iso=(offset:number)=>new Date(now+offset).toISOString();
const broadcast=(channel:string,territory:string,extra:any={})=>({channel,territory,official:true,evidenceLevel:'A',sourceType:'official-event',destinationPrecision:'channel',sourceUrl:'https://broadcaster.example/'+territory,checkedAt:iso(-3600000),validUntil:iso(3*DAY),languages:[],...extra});
const fixture=(over:any={})=>({id:'espn-1',title:'Barcelona vs Aston Villa',sport:'football',competition:'UEFA Champions League',startsAt:iso(DAY),homeTeam:{name:'Barcelona',badgeUrl:null},awayTeam:{name:'Aston Villa',badgeUrl:null},broadcasts:[broadcast('DAZN','ES'),broadcast('DAZN','DE'),broadcast('TNT Sports 1','GB')],canonicalPath:'/uefa-champions-league/barcelona-vs-aston-villa',...over});

test('channel pages are per channel feed and territory, with territory in the path',()=>{
 const pages=channelPages([fixture(),fixture({id:'espn-2',startsAt:iso(2*DAY),title:'Real Madrid vs Inter',homeTeam:{name:'Real Madrid'},awayTeam:{name:'Inter'},canonicalPath:'/uefa-champions-league/real-madrid-vs-inter',broadcasts:[broadcast('DAZN','ES')]})],now);
 const es=pages.find(p=>p.path==='/channels/dazn/spain'),de=pages.find(p=>p.path==='/channels/dazn/germany');
 assert.ok(es);assert.ok(de);assert.notEqual(es,de);
 assert.equal(es.events.length,2);assert.equal(de.events.length,1);
 assert.equal(es.name,'DAZN ES');assert.equal(de.name,'DAZN DE');
 assert.ok(pages.some(p=>p.path==='/channels/tnt-sports-1/united-kingdom'));
 assert.equal(channelPath(broadcast('DAZN','ES'),'ES'),'/channels/dazn/spain');
 // Past and cancelled fixtures never manufacture a page.
 assert.equal(channelPages([fixture({startsAt:iso(-DAY)})],now).length,0);
 assert.equal(channelPages([fixture({phase:'Cancelled'})],now).length,0);
});

test('same-named feeds in one country get deterministic suffixed slugs',()=>{
 const local=broadcast('Paramount+','US'),intl=broadcast('Paramount+','US',{feedEdition:'International service',destinationPrecision:'service'});
 const pages=channelPages([fixture({broadcasts:[intl,local]})],now).filter(p=>p.code==='US');
 assert.deepEqual(pages.map(p=>p.path).sort(),['/channels/paramount-2/united-states','/channels/paramount/united-states']);
 // Order of broadcasts in the data does not change the assignment.
 const again=channelPages([fixture({broadcasts:[local,intl]})],now).filter(p=>p.code==='US');
 assert.deepEqual(again.map(p=>[p.path,p.feedKey]),pages.map(p=>[p.path,p.feedKey]));
});

test('channel sitemap file is built from the same pages and added to the index',()=>{
 const a=fixture();
 const pages=channelPages([a],now);
 const files=buildSitemaps({pages:[{path:'/'}],competitions:[],teams:[],events:[a],state:{'espn-1':{changedAt:'2026-11-01T10:00:00Z'}},channels:pages.map(p=>({path:p.path,events:p.events}))});
 assert.ok(files.has('channels'));
 assert.match(sitemapIndex('https://whoplaysnow.com',files),/<loc>https:\/\/whoplaysnow.com\/sitemap-channels.xml<\/loc>/);
 const xml=urlset('https://whoplaysnow.com',files.get('channels')!);
 assert.match(xml,/<loc>https:\/\/whoplaysnow.com\/channels\/dazn\/spain<\/loc><lastmod>2026-11-01T10:00:00Z<\/lastmod>/);
 assert.match(xml,/<loc>https:\/\/whoplaysnow.com\/channels\/dazn\/germany<\/loc>/);
});

test('channel page html has unique content, fixture links and cross links, and no noindex',()=>{
 const events=[fixture(),fixture({id:'espn-2',startsAt:iso(2*DAY),title:'Real Madrid vs Inter',homeTeam:{name:'Real Madrid'},awayTeam:{name:'Inter'},competition:'LaLiga',canonicalPath:'/laliga/real-madrid-vs-inter',broadcasts:[broadcast('DAZN','ES'),broadcast('Movistar Plus+','ES')]})];
 const pages=channelPages(events,now),es=pages.find(p=>p.path==='/channels/dazn/spain')!;
 const {title,body,description}=channelPageHtml(es,pages,now);
 assert.match(title,/DAZN ES in Spain/);assert.match(description,/2 upcoming fixtures/);
 assert.match(body,/<h1>DAZN ES in Spain<\/h1>/);
 assert.match(body,/href="\/uefa-champions-league\/barcelona-vs-aston-villa"/);
 assert.match(body,/href="\/laliga\/real-madrid-vs-inter"/);
 assert.match(body,/href="\/competitions\/uefa-champions-league"/);
 assert.match(body,/href="\/channels\/movistar-plus\/spain"/);
 assert.match(body,/href="\/channels\/dazn\/germany"/);
 assert.match(body,/href="\/channels"/);
 assert.doesNotMatch(body,/noindex/);
 const de=channelPageHtml(pages.find(p=>p.path==='/channels/dazn/germany')!,pages,now);
 assert.notEqual(de.body,body);assert.match(de.body,/<h1>DAZN DE in Germany<\/h1>/);
});

async function withServer(files:Record<string,any>,run:(base:string)=>Promise<void>){
 const dir=await mkdtemp(join(tmpdir(),'wpn-channels-'));
 for(const [name,value] of Object.entries(files))await writeFile(join(dir,name),JSON.stringify(value));
 const port=36000+Math.floor(Math.random()*2000);
 const child=spawn(process.execPath,['--import','tsx','server.ts'],{env:{...process.env,DATA_DIR:dir,PORT:String(port),SITE_ORIGIN:'https://whoplaysnow.com'},stdio:'ignore'});
 try{
  const base='http://127.0.0.1:'+port;
  let ready=false;for(let i=0;i<400&&!ready;i++){try{ready=(await fetch(base+'/healthz')).ok;}catch{}if(!ready)await new Promise(r=>setTimeout(r,150));}
  if(!ready)throw Error('test server did not start within 60s');
  await run(base);
 }finally{child.kill();await rm(dir,{recursive:true,force:true});}
}

test('server: channel pages serve 200 with unique content, are linked, listed, and unknown slugs 404',{timeout:120000},async()=>{
 const t=Date.now(),at=(offset:number)=>new Date(t+offset).toISOString();
 const live=(id:string,offset:number,home:string,away:string,competition:string,broadcasts:any[])=>({...fixture({id,startsAt:at(offset),title:home+' vs '+away,homeTeam:{name:home,badgeUrl:null},awayTeam:{name:away,badgeUrl:null},competition,fixtureSource:{name:'ESPN',url:'https://www.espn.com/',checkedAt:at(-3600000)},broadcasts:broadcasts.map(b=>({...b,checkedAt:at(-3600000),validUntil:at(9*DAY)}))}),canonicalPath:undefined});
 const es=[broadcast('DAZN','ES'),broadcast('Movistar Plus+','ES')],de=[broadcast('DAZN','DE')];
 const raw=[live('espn-1',DAY,'Barcelona','Inter','UEFA Champions League',[...es,...de]),live('espn-2',2*DAY,'Real Madrid','Sevilla','LaLiga',es),live('espn-3',3*DAY,'Arsenal','Chelsea','Premier League',es)];
 const routed=assignEventPaths(raw,{});const events=routed.events;
 await withServer({'schedule.json':{generatedAt:at(0),sources:[],events},'seo-state.json':{version:1,entries:{}}},async base=>{
  const get=(path:string)=>fetch(base+path,{redirect:'manual'});
  // Three example channel pages: same channel in two countries, another channel at home.
  const daznEs=await get('/channels/dazn/spain');assert.equal(daznEs.status,200);
  const esHtml=await daznEs.text();
  assert.match(esHtml,/<link rel="canonical" href="https:\/\/whoplaysnow.com\/channels\/dazn\/spain">/);
  assert.match(esHtml,/<meta name="robots" content="max-image-preview:large">/);
  assert.match(esHtml,/<h1>DAZN ES in Spain<\/h1>/);
  assert.match(esHtml,/3 upcoming listings/);
  assert.match(esHtml,/href="\/premier-league\/arsenal-vs-chelsea"/);
  assert.match(esHtml,/href="\/channels\/movistar-plus\/spain"/);
  assert.match(esHtml,/href="\/channels\/dazn\/germany"/);
  const daznDe=await get('/channels/dazn/germany');assert.equal(daznDe.status,200);
  const deHtml=await daznDe.text();assert.match(deHtml,/<h1>DAZN DE in Germany<\/h1>/);assert.notEqual(deHtml,esHtml);
  const movistar=await get('/channels/movistar-plus/spain');assert.equal(movistar.status,200);
  assert.match(await movistar.text(),/<h1>Movistar Plus\+ ES in Spain<\/h1>/);
  // The directory card links to the detail page and keeps the next-event link.
  const directory=await (await get('/channels?country=ES&countryMode=manual')).text();
  assert.match(directory,/<a href="\/channels\/dazn\/spain">DAZN ES<\/a>/);
  assert.match(directory,/Next: Barcelona vs Inter/);
  // Event pages link channel names in the by-country guide to channel pages.
  const event=await (await get('/premier-league/arsenal-vs-chelsea')).text();
  assert.match(event,/<a href="\/channels\/dazn\/spain">DAZN<\/a>/);
  // Sitemap: the channels file exists, is in the index, and lists exactly these pages.
  assert.match(await (await get('/sitemap.xml')).text(),/sitemap-channels.xml/);
  const sitemap=await (await get('/sitemap-channels.xml')).text();
  for(const path of ['/channels/dazn/spain','/channels/dazn/germany','/channels/movistar-plus/spain'])assert.ok(sitemap.includes('<loc>https://whoplaysnow.com'+path+'</loc>'),path);
  // Unknown channels are a real 404 with a channel-specific page, not a match fallthrough.
  for(const path of ['/channels/no-such-channel/spain','/channels/dazn/atlantis','/channels/dazn-es']){const r=await get(path);assert.equal(r.status,404,path);const html=await r.text();assert.match(html,/CHANNEL NOT FOUND/,path);assert.doesNotMatch(html,/MATCH NOT FOUND/,path);}
  // Case variants canonicalise like the watch pages.
  const upper=await get('/channels/dazn/Spain');assert.equal(upper.status,301);assert.equal(upper.headers.get('location'),'/channels/dazn/spain');
 });
});

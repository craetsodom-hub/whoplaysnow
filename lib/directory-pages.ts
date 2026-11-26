import {eventPath,esc,sports,competitionPath,competitionBadge,channelBadge,compareBroadcasters,renderMatches,competitionRank,sportKey,channelDisplayName,channelFeedKey} from '../public/core.js';
import countries from './matches/country-labels.json' with {type:'json'};
import {ALL_SPORT_COMPETITIONS} from './matches/competitions';
import {decorateEvent,normalizeArtworkName} from './artwork';
import {channelName} from './event-seo';
import {competitionIntro} from './page-intros';
import {watchPages,watchPageHtml,countryName,type WatchPage} from './watch-pages';
import {channelPages,channelPageHtml,countrySlug,type ChannelPage} from './channel-pages';
import territories from './matches/viewing-territories.json' with {type:'json'};

// One computation per schedule view: the sitemap, build and every page share it.
const watchCache=new WeakMap<any[],WatchPage[]>();
export const watchPagesFor=(events:any[])=>{let pages=watchCache.get(events);if(!pages){pages=watchPages(events);watchCache.set(events,pages);}return pages;};
const channelCache=new WeakMap<any[],ChannelPage[]>();
export const channelPagesFor=(events:any[])=>{let pages=channelCache.get(events);if(!pages){pages=channelPages(events);channelCache.set(events,pages);}return pages;};

// Keep reviewed competitions discoverable between editions. Empty calendar
// slots are not fixtures, and must not manufacture dates, opponents or TV.
export function competitionDirectory(events:any[]) {
 const rows=new Map<string,{name:string;event:any;events:any[]}>();
 const displayNames:Record<string,string>={'Liga ACB':'Spanish Liga ACB','LNB Betclic Élite':'French LNB','Gallagher Premiership':'English Prem Rugby','Top 14':'French Top 14','Six Nations Championship':'Six Nations'};
 const identity=(e:any)=>sportKey(e.sport)+'|'+normalizeArtworkName(e.competition);
 for(const c of ALL_SPORT_COMPETITIONS){
  const name=displayNames[c.name]||c.name;
  const event=decorateEvent({competition:name,sport:c.sport,competitionKey:c.key,competitionLogo:'logo' in c?c.logo:null,broadcasts:[],homeTeam:null,awayTeam:null});
  if(event.competitionLogo)rows.set(identity(event),{name,event,events:[]});
 }
 for(const event of events){
  const id=identity(event),row=rows.get(id)||{name:event.competition,event,events:[]};
  row.events.push(event);row.event={...event,competitionLogo:event.competitionLogo||row.event.competitionLogo};rows.set(id,row);
 }
 return [...rows.values()].sort((a,b)=>competitionRank(a.event)-competitionRank(b.event)||a.name.localeCompare(b.name));
}
const shortDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'});
// Season rights from official announcements answer "where can I watch X in
// <country>" before match-level listings exist. Countries without published
// rights fall back to channels in upcoming match listings, labelled as such.
export function rightsByCountry(events:any[],now=Date.now()){
 const rows=new Map<string,{holders:Set<string>;listed:Set<string>;source?:string;season?:string}>();
 const row=(code:string)=>{if(!rows.has(code))rows.set(code,{holders:new Set(),listed:new Set()});return rows.get(code)!;};
 for(const e of events){
  for(const r of e.broadcastRights||[]){
   if(r.sourceType!=='official-rights'||!r.territory||Date.parse(r.validThrough)<now||Date.parse(r.validFrom)>now)continue;
   const x=row(r.territory);for(const h of r.holders||[])if(h?.name)x.holders.add(h.name);
   if(!x.source&&/^https:\/\//.test(r.sourceUrl||''))x.source=r.sourceUrl;x.season||=r.season;
  }
  if(Date.parse(e.startsAt)>now&&!/cancel|postpon|confirm/i.test(e.phase||''))for(const b of e.broadcasts||[])row(b.territory).listed.add(channelName(b));
 }
 return [...rows].map(([code,r])=>({code,name:(countries as any)[code]||code,...r})).filter(r=>r.holders.size||r.listed.size).sort((a,b)=>a.name.localeCompare(b.name));
}
export function registerDirectories(app:any,{schedule,shell,country,controls,origin}:any){
 const upcoming=(data:any)=>data.events.filter((e:any)=>Date.parse(e.startsAt)>Date.now()&&!/cancel|postpon|confirm/i.test(e.phase||''));
 app.get('/competitions',async(req:any,res:any)=>{const data=await schedule(country(req));const entries=competitionDirectory(upcoming(data));const body='<main id="main" class="directory-page"><span class="kicker">FIND YOUR COMPETITION</span><h1>LEAGUES. CUPS.<br>THE WHOLE SEASON.</h1><p class="directory-intro">Browse '+entries.length+' competitions, including domestic cups, supercups, women’s competitions and international tournaments. Fixtures appear as published schedules become available.</p>'+sports.filter(([k]:any)=>k!=='all').map(([key,label]:any)=>{const items=entries.filter(row=>sportKey(row.event.sport)===key);return items.length?'<section class="directory-section"><h2>'+esc(label)+'</h2><div class="directory-grid">'+items.map(({name,event,events})=>'<a class="directory-card" href="'+competitionPath(name)+'">'+competitionBadge(event)+'<span><strong>'+esc(name)+'</strong><small>'+(events.length?events.length+' upcoming fixtures':'Awaiting the next published fixtures')+'</small></span><b aria-hidden="true">↗</b></a>').join('')+'</div></section>':'';}).join('')+'</main>';res.send(shell('Sports competitions — leagues, cups & TV guide',body,'/competitions','Explore sports competitions, upcoming fixtures and country-specific broadcaster listings.'));});
 app.get('/competitions/:slug',async(req:any,res:any)=>{const data=await schedule(country(req));const entry=competitionDirectory(data.events).find(row=>competitionPath(row.name)==='/competitions/'+req.params.slug);if(!entry){res.status(404).send(shell('Competition not found','<main id="main" class="article-page"><h1>COMPETITION NOT FOUND.</h1><a class="primary" href="/competitions">Browse competitions</a></main>',req.path,'Competition not found.',true));return;}const {name,event:competition,events:all}=entry;const events=upcoming({events:all});const selected=events.slice(0,40);const c=country(req);
  const rights=rightsByCountry(all),sources=[...new Set(rights.map(r=>r.source).filter(Boolean))].slice(0,6) as string[],names=new Set(all.map((e:any)=>e.competition));
  const teams=[...(data.teams?.values()||[])].filter((t:any)=>t.indexable&&[...t.competitions].some((n:any)=>names.has(n))).sort((a:any,b:any)=>a.name.localeCompare(b.name));
  const teamList='<ul class="link-columns">'+teams.map((t:any)=>'<li><a href="'+t.path+'">'+esc(t.name)+'</a></li>').join('')+'</ul>';
  const later=events.slice(40);
  const base=await schedule('GB'),watchLinks=new Map(watchPagesFor(base.events).filter(p=>p.competition===name).map(p=>[p.code,p.path]));
  const rightsRow=(r:any)=>'<div><dt>'+(watchLinks.has(r.code)?'<a href="'+watchLinks.get(r.code)+'">'+esc(r.name)+'</a>':esc(r.name))+'</dt><dd>'+esc((r.holders.size?[...r.holders]:[...r.listed].slice(0,4)).join(', '))+'<small>'+(r.holders.size?'Rights holder'+(r.holders.size>1?'s':'')+(r.season?' · '+esc(r.season):''):'From upcoming match listings')+'</small></dd></div>';
  const body='<main id="main" class="directory-page"><a class="back-link" href="/competitions">← All competitions</a><section class="directory-hero">'+competitionBadge(competition)+'<div><span class="kicker">FIXTURES & TV GUIDE</span><h1>'+esc(name)+'</h1></div></section>'+competitionIntro(name,events,rights,sportKey(competition.sport)==='motorsport'?'race':'fixture')+'<form class="directory-country" method="get">'+controls({country:c})+'<button class="secondary" type="submit">Apply</button></form><section class="schedule-board">'+(selected.length?renderMatches(selected,{sport:'all',q:'',country:c,tz:'Europe/London',date:'',view:'saved',saved:selected.map((e:any)=>e.id),watch:false}):'<div class="empty"><h2>The next fixtures are on their way.</h2><p>No upcoming fixtures are currently published for this competition. Check the main schedule for other events.</p><a class="primary" href="/">Schedule</a></div>')+'</section>'+(later.length?'<section class="directory-section"><h2>Later fixtures</h2><details><summary>Show '+later.length+' more '+esc(name)+' fixtures</summary><ul class="fixture-list">'+later.map((e:any)=>'<li><a href="'+eventPath(e)+'"><time datetime="'+esc(e.startsAt)+'">'+esc(shortDate.format(new Date(e.startsAt)))+'</time><span>'+esc(e.homeTeam?.name&&e.awayTeam?.name?e.homeTeam.name+' vs '+e.awayTeam.name:e.title)+'</span></a></li>').join('')+'</ul></details></section>':'')+(rights.length?'<section class="directory-section" id="where-to-watch"><h2>Where to watch '+esc(name)+'</h2><p>Broadcasters by country. Season rights holders come from official rights announcements, and a single event may be shown by only one of them. Countries without published rights show the channels in upcoming match listings.</p><dl class="rights-list">'+rights.slice(0,12).map(rightsRow).join('')+'</dl>'+(rights.length>12?'<details><summary>Show all '+rights.length+' countries</summary><dl class="rights-list">'+rights.slice(12).map(rightsRow).join('')+'</dl></details>':'')+(sources.length?'<p class="rights-note">Rights sources: '+sources.map(url=>'<a href="'+esc(url)+'" rel="noopener noreferrer" target="_blank">'+esc(new URL(url).hostname.replace(/^www\./,''))+'</a>').join(', ')+'</p>':'')+'</section>':'')+(teams.length?'<section class="directory-section"><h2>Team TV schedules</h2>'+(teams.length>40?'<details><summary>Show all '+teams.length+' teams</summary>'+teamList+'</details>':teamList)+'</section>':'')+'<section class="directory-section"><h2>How to find the right channel</h2><p>Select a fixture for its country-specific listings, schedule source, local kickoff time and calendar download. TV rights and subscriptions vary by territory. A missing listing means coverage is unconfirmed.</p></section></main>';
  const countryCount=rights.filter(r=>r.holders.size||r.listed.size).length;
  res.send(shell('Where to watch '+name+': TV channels, fixtures & kick-off times',body,competitionPath(name),(events.length?events.length+' upcoming '+name+' fixtures with kick-off times':'The next '+name+' fixtures')+(countryCount?', plus TV channels and rights holders in '+countryCount+' '+(countryCount===1?'country':'countries'):' and where to watch them in your country')+'.',!events.length&&!rights.some(r=>r.holders.size),[{'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Competitions',item:origin+'/competitions'},{'@type':'ListItem',position:2,name,item:origin+competitionPath(name)}]}]));});
 app.get('/competitions/:slug/:country',async(req:any,res:any)=>{
  const base=await schedule('GB'),pages=watchPagesFor(base.events),path=('/competitions/'+req.params.slug+'/'+req.params.country).toLowerCase(),page=pages.find(p=>p.path===path);
  if(!page){res.status(404).send(shell('Page not found','<main id="main" class="article-page"><h1>PAGE NOT FOUND.</h1><p>No viewing guide is published for this competition and country.</p><a class="primary" href="/competitions">Browse competitions</a></main>',req.path,'Page not found.',true));return;}
  if(req.path!==page.path){res.redirect(301,page.path);return;}
  // The country's own view carries its localised services for each fixture.
  const local=await schedule(page.code),ids=new Set(page.events.map((e:any)=>e.id)),localized=local.events.filter((e:any)=>ids.has(e.id));
  const {title,body,description}=watchPageHtml(page,localized.length?localized:page.events,pages);
  res.send(shell(title,body,page.path,description,false,[{'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Competitions',item:origin+'/competitions'},{'@type':'ListItem',position:2,name:page.competition,item:origin+competitionPath(page.competition)},{'@type':'ListItem',position:3,name:countryName(page.code),item:origin+page.path}]}]));
 });
 app.get('/channels',async(req:any,res:any)=>{const data=await schedule(country(req));const c=country(req);const rows=new Map<string,any>();for(const e of upcoming(data))for(const b of e.broadcasts.filter((b:any)=>b.territory===c)){const row=rows.get(channelFeedKey(b))||{broadcast:b,events:[]};if(!row.events.some((x:any)=>x.id===e.id))row.events.push(e);rows.set(channelFeedKey(b),row);}const channelLinks=new Map(channelPagesFor(data.events).filter((p:any)=>p.code===c).map((p:any)=>[p.feedKey,p.path]));const body='<main id="main" class="directory-page"><span class="kicker">YOUR SPORTS TV DIRECTORY</span><h1>FIND YOUR CHANNEL.</h1><p class="directory-intro">Channels and services with upcoming listings for '+esc((countries as any)[c])+'. These are published listings, not a complete list of sports broadcasters in this country.</p><form class="directory-country" method="get">'+controls({country:c})+'<button class="secondary" type="submit">Apply</button></form><div class="directory-grid">'+[...rows].sort((a,b)=>compareBroadcasters(a[1].broadcast,b[1].broadcast,c)).map(([name,row])=>'<article class="directory-card channel-card">'+channelBadge(row.broadcast)+'<div><h2 title="'+esc(channelDisplayName(row.broadcast))+'">'+(channelLinks.has(name)?'<a href="'+channelLinks.get(name)+'">'+esc(channelDisplayName(row.broadcast))+'</a>':esc(channelDisplayName(row.broadcast)))+'</h2><small>'+row.events.length+' upcoming listings</small><a href="'+eventPath(row.events[0])+'?country='+c+'&countryMode=manual">Next: '+esc(row.events[0].title)+' →</a></div></article>').join('')+'</div>'+(!rows.size?'<div class="empty"><h2>No upcoming channel listings yet.</h2><p>Choose another country or return closer to kickoff.</p></div>':'')+'<section class="directory-section"><h2>Before you subscribe</h2><p>Open the match details and check the linked broadcaster’s current schedule. A service logo identifies the provider; it does not guarantee access to every event. Geographic restrictions, packages and blackout rules may apply.</p></section></main>';res.send(shell('Sports TV channels & streaming services',body,'/channels','Browse sports broadcasters with upcoming event listings in your country.',Boolean(req.query.country)));});
 const channelNotFound=(req:any,res:any)=>res.status(404).send(shell('Channel not found','<main id="main" class="article-page"><h1>CHANNEL NOT FOUND.</h1><p>No channel page is published for this channel and country. Listings appear here once a broadcaster has upcoming fixtures.</p><a class="primary" href="/channels">Browse channels</a></main>',req.path,'Channel not found.',true));
 app.get('/channels/:slug',channelNotFound);
 app.get('/channels/:slug/:country',async(req:any,res:any)=>{
  const base=await schedule('GB');let pages=channelPagesFor(base.events);
  const path=('/channels/'+req.params.slug+'/'+req.params.country).toLowerCase();
  let page=pages.find(p=>p.path===path);
  if(!page){
   // A feed added only for its own country's view (a worldwide service the GB
   // view does not carry) still resolves, as the watch pages' localised view does.
   const code=(territories.territories as string[]).find(c=>countrySlug(c)===req.params.country.toLowerCase());
   if(code&&code!=='GB'){const localPages=channelPagesFor((await schedule(code)).events);page=localPages.find(p=>p.path===path);if(page)pages=localPages;}
  }
  if(!page){channelNotFound(req,res);return;}
  if(req.path!==page.path){res.redirect(301,page.path);return;}
  // The country's own view carries its localised services for each fixture.
  const local=await schedule(page.code),ids=new Set(page.events.map((e:any)=>e.id));
  const localized=local.events.filter((e:any)=>ids.has(e.id)&&(e.broadcasts||[]).some((b:any)=>b.territory===page.code&&channelFeedKey(b)===page.feedKey)).sort((a:any,b:any)=>a.startsAt.localeCompare(b.startsAt));
  const effective=localized.length?{...page,events:localized,broadcast:localized[0].broadcasts.find((b:any)=>b.territory===page.code&&channelFeedKey(b)===page.feedKey)}:page;
  const {title,body,description}=channelPageHtml(effective,pages);
  res.send(shell(title,body,page.path,description,false,[{'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Channels',item:origin+'/channels'},{'@type':'ListItem',position:2,name:page.name,item:origin+page.path}]}]));
 });
}

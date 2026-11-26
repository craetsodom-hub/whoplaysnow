import {eventPath,esc,competitionPath,channelBadge,compareBroadcasters,channelDisplayName,channelFeedKey} from '../public/core.js';
import {routeSlug} from '../public/event-routes.js';
import {channelName,countryName} from './event-seo';

// "Where to watch on <channel> in <country>" pages: one crawlable URL per
// channel feed and territory, e.g. /channels/dazn/spain. Territory is a path
// segment, never a query string, because the same channel name is a different
// service in each country (DAZN ES is not DAZN DE) and robots.txt blocks the
// ?country= variants of /channels. A page exists only while the channel has
// at least one upcoming listing in that country — the same rule the /channels
// directory uses — so every listed URL answers with real fixtures.
export type ChannelPage={key:string;feedKey:string;code:string;name:string;baseSlug:string;slug:string;path:string;broadcast:any;events:any[]};

export const channelSlugBase=(b:any)=>routeSlug(channelName(b));
export const countrySlug=(code:string)=>routeSlug(countryName(code));
export const channelPath=(b:any,code:string)=>'/channels/'+channelSlugBase(b)+'/'+countrySlug(code);

const live=(e:any,now:number)=>Date.parse(e.startsAt)>now&&!/cancel|postpon|confirm/i.test(e.phase||'');

export function channelPages(events:any[],now=Date.now()):ChannelPage[]{
 const rows=new Map<string,ChannelPage>();
 for(const e of events){
  if(!live(e,now))continue;
  for(const b of e.broadcasts||[]){
   if(!b.territory||!b.channel)continue;
   const feedKey=channelFeedKey(b),key=b.territory+'|'+feedKey;
   let row=rows.get(key);
   if(!row){row={key,feedKey,code:b.territory,name:channelDisplayName(b),baseSlug:channelSlugBase(b),slug:'',path:'',broadcast:b,events:[]};rows.set(key,row);}
   if(!row.events.some((x:any)=>x.id===e.id))row.events.push(e);
  }
 }
 // Distinct feeds can share a name and audio labels in one country (a local
 // feed and an international-service feed). Suffix later feeds deterministically
 // by feed key so the server, sitemap and build always agree on the URL.
 const bySlug=new Map<string,ChannelPage[]>();
 for(const row of rows.values()){
  row.events.sort((a:any,b:any)=>a.startsAt.localeCompare(b.startsAt));
  const group=bySlug.get(row.code+'|'+row.baseSlug)||[];group.push(row);bySlug.set(row.code+'|'+row.baseSlug,group);
 }
 for(const group of bySlug.values()){
  group.sort((a,b)=>a.feedKey.localeCompare(b.feedKey));
  group.forEach((row,i)=>{row.slug=i?row.baseSlug+'-'+(i+1):row.baseSlug;row.path='/channels/'+row.slug+'/'+countrySlug(row.code);});
 }
 return [...rows.values()].sort((a,b)=>countryName(a.code).localeCompare(countryName(b.code))||compareBroadcasters(a.broadcast,b.broadcast,a.code));
}

const shortDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'});
const matchup=(e:any)=>e.homeTeam?.name&&e.awayTeam?.name?e.homeTeam.name+' vs '+e.awayTeam.name:e.title;
const list=(items:string[])=>items.length<2?items.join(''):items.slice(0,-1).join(', ')+' and '+items.at(-1);

export function channelPageHtml(page:ChannelPage,all:ChannelPage[],now=Date.now()){
 const {name,code}=page,country=countryName(code);
 const fixtures=page.events.filter((e:any)=>live(e,now)).sort((a:any,b:any)=>a.startsAt.localeCompare(b.startsAt));
 const competitions=[...new Map(fixtures.map((e:any)=>[e.competition,fixtures.filter((x:any)=>x.competition===e.competition)])).entries()].sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]));
 const next=fixtures[0];
 const intro=name+' has '+fixtures.length+' upcoming '+(fixtures.length===1?'listing':'listings')+' in '+country+', across '+competitions.length+' '+(competitions.length===1?'competition':'competitions')+(competitions.length?': '+list(competitions.slice(0,4).map(([n])=>n))+(competitions.length>4?' and '+(competitions.length-4)+' more':''):'')+'.'
  +(next?' Next is '+matchup(next)+' ('+next.competition+') on '+shortDate.format(new Date(next.startsAt))+'.':'')
  +' Kick-off times below are in UK time; each fixture page shows your local time and the full channel list by country.';
 const rows=fixtures.slice(0,40).map((e:any)=>'<li><a href="'+eventPath(e)+'"><time datetime="'+esc(e.startsAt)+'">'+esc(shortDate.format(new Date(e.startsAt)))+'</time><span>'+esc(matchup(e))+'</span></a><small>'+esc(e.competition)+'</small></li>').join('');
 const others=all.filter(p=>p.code===code&&p.key!==page.key);
 const elsewhere=all.filter(p=>p.code!==code&&p.baseSlug===page.baseSlug&&channelName(p.broadcast)===channelName(page.broadcast)).sort((a,b)=>countryName(a.code).localeCompare(countryName(b.code)));
 const body='<main id="main" class="directory-page"><a class="back-link" href="/channels">← All channels</a><section class="directory-hero">'+channelBadge(page.broadcast)+'<div><span class="kicker">'+esc(country.toUpperCase())+' TV GUIDE</span><h1>'+esc(name)+' in '+esc(country)+'</h1></div></section><p class="directory-intro">'+esc(intro)+'</p>'
  +'<section class="directory-section"><h2>Upcoming fixtures on '+esc(name)+' in '+esc(country)+'</h2>'+(rows?'<ul class="fixture-list watch-list">'+rows+'</ul>':'<p>No upcoming fixtures are published right now.</p>')+(fixtures.length>40?'<p>Showing the next 40 of '+fixtures.length+' listings.</p>':'')+'</section>'
  +(competitions.length?'<section class="directory-section"><h2>Competitions on '+esc(name)+' in '+esc(country)+'</h2><ul class="link-columns">'+competitions.map(([n,list])=>'<li><a href="'+competitionPath(n)+'">'+esc(n)+'</a> ('+list.length+')</li>').join('')+'</ul></section>':'')
  +(elsewhere.length?'<section class="directory-section"><h2>'+esc(channelName(page.broadcast))+' in other countries</h2><ul class="link-columns">'+elsewhere.map(p=>'<li><a href="'+p.path+'">'+esc(countryName(p.code))+'</a></li>').join('')+'</ul></section>':'')
  +(others.length?'<section class="directory-section"><h2>Other channels in '+esc(country)+'</h2><ul class="link-columns">'+others.map(p=>'<li><a href="'+p.path+'">'+esc(p.name)+'</a> ('+p.events.length+')</li>').join('')+'</ul></section>':'')
  +'<section class="directory-section"><h2>Before you subscribe</h2><p>Open the match details and check the linked broadcaster’s current schedule. A service logo identifies the provider; it does not guarantee access to every event. Geographic restrictions, packages and blackout rules may apply.</p></section></main>';
 const title=name+' in '+country+': TV schedule & upcoming fixtures';
 const description=name+' on TV in '+country+': '+fixtures.length+' upcoming fixtures with kick-off times'+(competitions.length?', including '+list(competitions.slice(0,3).map(([n])=>n)):'')+'.';
 return {title,body,description};
}

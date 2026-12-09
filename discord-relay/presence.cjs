'use strict';
const clean=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,180):'';
const validStamp=value=>Number.isSafeInteger(value)&&value>0;
function mediaOf(activities){
 for(const a of Array.isArray(activities)?activities:[]){
  if(!a||![2,3].includes(a.type)||/^vrchat$/i.test(clean(a.name)))continue;
  const text=clean(a.details)||clean(a.state)||clean(a.name);
  if(text){
   const start=a.timestamps?.start,end=a.timestamps?.end;
   const hasStart=validStamp(start),hasEnd=validStamp(end);
   const timing=hasStart&&hasEnd&&end<=start?{}:{...(hasStart?{start}:{}),...(hasEnd?{end}:{})};
   const state=clean(a.state),name=clean(a.name);
   // Spotify uses state for artists. For other sources, only use an explicitly labeled byline.
   const by=state!==text?(a.type===2&&/^spotify$/i.test(name)?state:state.match(/^by\s+(.+)$/i)?.[1]):'';
   const title=by?text+' by '+Array.from(by).slice(0,80).join(''):text;
   return {label:a.type===2?'Listening to':'Watching',text:title,...timing};
  }
 }
 return null;
}
function timecode(ms){
 const s=Math.floor(ms/1000),tail=String(s%60).padStart(2,'0'),minutes=Math.floor(s/60);
 return minutes<60?minutes+':'+tail:Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0')+':'+tail;
}
function displayMedia(media,now){
 if(!media)return null;
 const {label,text,start,end}=media;
 // Discord supports start and end independently; don't infer the missing value.
 let progress='';
 if(validStamp(start)&&validStamp(end)&&end>start){
  progress=timecode(Math.max(0,Math.min(now,end)-start))+'/'+timecode(end-start);
 }else if(validStamp(start)&&now>=start){
  progress=timecode(now-start)+' elapsed';
 }else if(validStamp(end)&&now<end){
  progress=timecode(end-now)+' left';
 }
 return {label,text:progress?progress+' · '+text:text};
}
function createPresence(token,guildId,{Socket=globalThis.WebSocket,now=Date.now}={}){
 const watched=new Map();
 let ws,beat,retry,seq,acked,ready=false,closed=false,failed=false,nextAttempt=0;
 const sweep=()=>{for(const [id,entry] of watched)if(entry.until<=now())watched.delete(id)};
 const send=(op,d)=>{if(ws?.readyState===1)ws.send(JSON.stringify({op,d}));};
 const request=ids=>{for(let i=0;i<ids.length;i+=100)send(8,{guild_id:guildId,user_ids:ids.slice(i,i+100),presences:true});};
 function update(p){
  const row=watched.get(p?.user?.id);
  if(row&&row.until>now())row.media=p.status==='offline'?null:mediaOf(p.activities);
 }
 function connect(){
  retry=null;
  if(closed||failed||ws||now()<nextAttempt)return;
  const thisWs=ws=new Socket('wss://gateway.discord.gg/?v=10&encoding=json');
  seq=null;acked=true;ready=false;
  thisWs.addEventListener('message',event=>{
   if(thisWs!==ws||closed)return;
   let p;try{p=JSON.parse(event.data)}catch{return}
   if(p.s!=null)seq=p.s;
   if(p.op===10&&Number.isFinite(p.d?.heartbeat_interval)){
    send(2,{token,intents:257,properties:{os:process.platform,browser:'VelaVoice',device:'VelaVoice'}});
    beat=setInterval(()=>{if(!acked){thisWs.close();return}acked=false;send(1,seq)},p.d.heartbeat_interval);
   }else if(p.op===11)acked=true;
   else if(p.op===1)send(1,seq);
   else if(p.op===7||p.op===9)thisWs.close();
   else if(p.t==='GUILD_CREATE'&&p.d?.id===guildId){
    ready=true;console.info('[Vela Link] Discord presence ready');sweep();for(const entry of p.d.presences||[])update(entry);request([...watched.keys()]);
   }else if(p.t==='GUILD_DELETE'&&p.d?.id===guildId){
    ready=false;for(const e of watched.values())e.media=null;
   }else if(p.t==='PRESENCE_UPDATE'&&p.d?.guild_id===guildId)update(p.d);
   else if(p.t==='GUILD_MEMBERS_CHUNK'&&p.d?.guild_id===guildId)for(const entry of p.d.presences||[])update(entry);
  });
  thisWs.addEventListener('close',event=>{
   if(ws!==thisWs)return;
   ws=null;ready=false;clearInterval(beat);for(const row of watched.values())row.media=null;
   if(!closed)console.warn('[Vela Link] Discord presence disconnected:',event.code);
   // Retry slowly while sharing is active if Presence Intent was disabled.
   if(event.code===4014)nextAttempt=now()+90000;
   failed=[4004,4010,4011,4012,4013].includes(event.code);
   if(!closed&&!failed&&event.code!==4014&&watched.size)retry=setTimeout(connect,10000);
  });
 }
 return {
  watch(id){
   sweep();let e=watched.get(id);
   if(!e){e={media:null,until:0};watched.set(id,e);if(ready)request([id]);}
   e.until=now()+30000;
   if(!ws&&!retry)connect();
   return displayMedia(e.media,now());
  },
  forget(id){watched.delete(id);},
  close(){closed=true;clearTimeout(retry);clearInterval(beat);watched.clear();ws?.close();}
 };
}
module.exports={createPresence,mediaOf,displayMedia};

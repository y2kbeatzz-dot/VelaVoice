'use strict';
const endpoint='wss://gateway.discord.gg/?v=10&encoding=json';
const clean=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,180):'';
function selectMedia(activities) {
  for(const a of Array.isArray(activities)?activities:[]){
    if(!a || ![2,3].includes(a.type) || /^vrchat$/i.test(clean(a.name)))continue;
    const title=clean(a.details)||clean(a.state)||clean(a.name);
    if(title)return {label:a.type===3?'Watching':'Listening to',text:title};
  }
  return null;
}
function createFeed({token,userId,guildId,Socket=globalThis.WebSocket}){
  let current=null,socket,heartbeat,retry,seq,ack,closed=false,unavailable=false;
  const config=Boolean(token&&/^\d{17,20}$/.test(userId||'')&&/^\d{17,20}$/.test(guildId||'')&&Socket);
  function connect(){
    if(closed||!config)return;
    current=null;seq=null;ack=true;
    const ws=socket=new Socket(endpoint);
    const send=(op,d)=>{if(ws.readyState===1)ws.send(JSON.stringify({op,d}))};
    ws.addEventListener('message',event=>{
      if(socket!==ws||closed)return;
      let p;try{p=JSON.parse(event.data)}catch{return}
      if(p.s!=null)seq=p.s;
      if(p.op===10){
        const ms=p.d?.heartbeat_interval;
        if(!Number.isFinite(ms)||ms<1000){ws.close();return}
        send(2,{token,intents:(1|256),properties:{os:process.platform,browser:'VelaVoice',device:'VelaVoice'},presence:undefined});
        heartbeat=setInterval(()=>{if(!ack){ws.close();return}ack=false;send(1,seq)},ms);
      }else if(p.op===11)ack=true;
      else if(p.op===1)send(1,seq);
      else if(p.op===7||p.op===9)ws.close();
      else if(p.t==='PRESENCE_UPDATE'&&p.d?.guild_id===guildId&&p.d?.user?.id===userId)
        current=p.d.status==='offline'?null:selectMedia(p.d.activities);
      else if(p.t==='GUILD_CREATE'&&p.d?.id===guildId){
        const presence=p.d.presences?.find(x=>x.user?.id===userId);
        current=presence&&presence.status!=='offline'?selectMedia(presence.activities):null;
      }else if(p.t==='GUILD_DELETE'&&p.d?.id===guildId)current=null;
    });
    ws.addEventListener('error',()=>{current=null});
    ws.addEventListener('close',e=>{
      if(socket!==ws)return;
      current=null;clearInterval(heartbeat);
      unavailable=[4004,4010,4011,4012,4013,4014].includes(e.code);
      if(!closed&&!unavailable)retry=setTimeout(connect,10000);
    },{once:true});
  }
  return {get:()=>({configured:config,unavailable,media:current}),start(){if(config&&!socket&&!closed)connect()},close(){closed=true;current=null;clearInterval(heartbeat);clearTimeout(retry);socket?.close()}};
}
module.exports={selectMedia,createFeed};

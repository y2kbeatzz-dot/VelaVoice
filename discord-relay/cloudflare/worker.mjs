import { DurableObject } from 'cloudflare:workers';
const ID=/^\d{17,20}$/, KEY=/^[A-Za-z0-9_-]{43}$/;
const BASE='https://discord.com/api/v10';
const age=90*86400*1000;
const nonce=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
const clean=s=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,180):'';
export function mediaOf(activities){
 for(const a of Array.isArray(activities)?activities:[]){
  if(!a||![2,3].includes(a.type)||/^vrchat$/i.test(clean(a.name)))continue;
  const text=clean(a.details)||clean(a.state)||clean(a.name);
  if(text)return {label:a.type===2?'Listening to':'Watching',text};
 }
 return null;
}
const respond=(status,data)=>new Response(typeof data==='string'?data:JSON.stringify(data),{status,headers:{
 'content-type':typeof data==='string'?'text/plain; charset=utf-8':'application/json; charset=utf-8',
 'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff',
 'content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"}});
const bearer=req=>/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get('authorization')||'')?.[1];
export default {fetch(req,env){
 const url=new URL(req.url),route=url.pathname;
 if(req.method==='GET'&&route==='/health')return respond(200,{ok:true});
 if(!['/v1/link/start','/v1/link/finish','/discord/callback','/v1/device','/v1/media'].includes(route))return respond(404,{error:'not_found'});
 return env.VELA_LINK.getByName('discord-presence').fetch(req);
}};
export class VelaLink extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);
  this.sql=ctx.storage.sql;
  this.sql.exec('CREATE TABLE IF NOT EXISTS devices (token TEXT PRIMARY KEY, user TEXT NOT NULL, expires INTEGER NOT NULL)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS links (poll TEXT PRIMARY KEY, state TEXT UNIQUE, expires INTEGER NOT NULL, user TEXT, error TEXT)');
  this.watchers=new Map();this.starts=new Map();
 }
 one(stmt,...bind){return this.sql.exec(stmt,...bind).toArray()[0];}
 form(extra){return new URLSearchParams({client_id:this.env.DISCORD_CLIENT_ID,client_secret:this.env.DISCORD_CLIENT_SECRET,...extra});}
 discord(path,init){
  return fetch(BASE+path,{...init,redirect:'error',signal:AbortSignal.timeout(8000)});
 }
 expire(){
  const now=Date.now();
  if(this.lastCleanup&&now-this.lastCleanup<60000)return;
  this.lastCleanup=now;
  this.sql.exec('DELETE FROM devices WHERE expires<=?',now);
  this.sql.exec('DELETE FROM links WHERE expires<=?',now);
  for(const [ip,r] of this.starts)if(r.expires<=now)this.starts.delete(ip);
 }
 async fetch(req){
  try{
   const {DISCORD_GUILD_ID:guild,DISCORD_CLIENT_ID:client,DISCORD_CLIENT_SECRET:secret,DISCORD_BOT_TOKEN:bot,PUBLIC_ORIGIN:origin}=this.env;
   if(!ID.test(guild||'')||!ID.test(client||'')||!secret||!bot)return respond(503,{error:'not_configured'});
   const url=new URL(req.url),route=url.pathname;
   const managed=/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname)&&url.protocol==='https:'&&!url.port;
   if(!origin&&!managed)return respond(503,{error:'not_configured'});
   const base=new URL(origin||url.origin);
   if(base.protocol!=='https:'||base.username||base.password||base.origin!==url.origin)return respond(403,{error:'invalid_origin'});
   const callback=new URL('/discord/callback',base).href,method=req.method,now=Date.now();
   this.expire();
   if(method==='POST'&&route==='/v1/link/start'){
    const ip=req.headers.get('cf-connecting-ip')||'unknown';
    const attempt=this.starts.get(ip),count=attempt&&attempt.expires>now?attempt.count:0;
    if(count>=8||this.starts.size>=500||this.one('SELECT COUNT(*) AS n FROM links WHERE expires>?',now).n>=250)return respond(429,{error:'try_again'});
    this.starts.set(ip,{count:count+1,expires:count?attempt.expires:now+60000});
    const state=nonce(),pollKey=nonce();
    this.sql.exec('INSERT INTO links (poll,state,expires) VALUES (?,?,?)',await hash(pollKey),await hash(state),now+300000);
    const auth=new URL('https://discord.com/oauth2/authorize');
    auth.search=new URLSearchParams({response_type:'code',client_id:client,redirect_uri:callback,scope:'identify',state,prompt:'consent'});
    return respond(201,{authorization:auth.href,pollKey,expiresIn:300});
   }
   if(method==='GET'&&route==='/discord/callback'){
    const state=url.searchParams.get('state')||'';
    if(!KEY.test(state))return respond(400,'The Discord link expired. Start again from VelaVoice.');
    const row=this.one('UPDATE links SET state=NULL WHERE state=? AND expires>? RETURNING poll',await hash(state),now);
    if(!row)return respond(400,'The Discord link expired. Start again from VelaVoice.');
    const result=(error,status,message)=>{this.sql.exec('UPDATE links SET error=? WHERE poll=?',error,row.poll);return respond(status,message);};
    const code=url.searchParams.get('code');
    if(!code||code.length>512)return result('authorization_declined',400,'No changes were made. Return to VelaVoice.');
    let access;
    try{
     const t=await this.discord('/oauth2/token',{method:'POST',body:this.form({grant_type:'authorization_code',code,redirect_uri:callback})});
     if(!t.ok)throw Error();
     access=(await t.json()).access_token;
     if(typeof access!=='string')throw Error();
     const u=await this.discord('/users/@me',{headers:{Authorization:'Bearer '+access}});
     if(!u.ok)throw Error();
     const id=(await u.json()).id;
     if(typeof id!=='string'||!ID.test(id))throw Error();
     const member=await this.discord('/guilds/'+guild+'/members/'+id,{headers:{Authorization:'Bot '+bot}});
     if(member.status===404)return result('join_required',403,'Join the Vela Link test server first, then reconnect in VelaVoice.');
     if(!member.ok)throw Error();
     this.sql.exec('UPDATE links SET user=? WHERE poll=?',id,row.poll);
     return respond(200,'Discord connected. Return to VelaVoice.');
    }catch{return result('discord_unavailable',502,'Discord could not link. Try again from VelaVoice.');}
    finally{if(access)this.ctx.waitUntil(this.discord('/oauth2/token/revoke',{method:'POST',body:this.form({token:access,token_type_hint:'access_token'})}).catch(()=>{}));}
   }
   const token=bearer(req);
   if(!token)return respond(401,{error:'not_linked'});
   const digest=await hash(token);
   if(method==='POST'&&route==='/v1/link/finish'){
    const row=this.one('SELECT user,error FROM links WHERE poll=? AND expires>?',digest,now);
    if(!row)return respond(404,{error:'link_expired'});
    if(row.error){this.sql.exec('DELETE FROM links WHERE poll=?',digest);return respond(409,{error:row.error});}
    if(!row.user)return respond(202,{pending:true});
    const deviceKey=nonce(),hashed=await hash(deviceKey);
    const used=this.one('DELETE FROM links WHERE poll=? AND expires>? RETURNING user',digest,Date.now());
    if(!used)return respond(404,{error:'link_expired'});
    this.sql.exec('INSERT INTO devices VALUES (?,?,?)',hashed,used.user,now+age);
    return respond(200,{deviceKey});
   }
   const device=this.one('SELECT user FROM devices WHERE token=? AND expires>?',digest,now);
   if(!device)return respond(401,{error:'not_linked'});
   if(method==='DELETE'&&route==='/v1/device'){
    this.sql.exec('DELETE FROM devices WHERE token=?',digest);this.watchers.delete(device.user);
    return respond(200,{ok:true});
   }
   if(method==='GET'&&route==='/v1/media'){
    let watch=this.watchers.get(device.user);
    if(!watch){watch={media:null,expires:now+25000,asked:0,seen:0};this.watchers.set(device.user,watch);}
    watch.expires=now+25000;
    if(!this.socket&&!this.connecting&&now>=(this.retryAt||0)){this.connecting=true;this.ctx.waitUntil(this.connect());}
    if(this.ready&&now-watch.asked>120000)this.requestPresence([device.user]);
    return respond(200,{media:now-watch.seen<150000?watch.media:null});
   }
   return respond(404,{error:'not_found'});
  }catch{return respond(500,{error:'temporarily_unavailable'});}
 }
 send(op,d){if(this.socket?.readyState===1)this.socket.send(JSON.stringify({op,d}));}
 requestPresence(ids){
  for(let i=0;i<ids.length;i+=100){let group=ids.slice(i,i+100);this.send(8,{guild_id:this.env.DISCORD_GUILD_ID,user_ids:group,presences:true});for(const id of group){const row=this.watchers.get(id);if(row)row.asked=Date.now();}}
 }
 presence(p){const watch=this.watchers.get(p?.user?.id);if(watch&&watch.expires>Date.now()){watch.seen=Date.now();watch.media=p.status==='offline'?null:mediaOf(p.activities);}}
 async connect(){
  try{
   const result=await fetch('https://gateway.discord.gg/?v=10&encoding=json',{headers:{Upgrade:'websocket'},signal:AbortSignal.timeout(10000)});
   const socket=result.webSocket;if(!socket)throw Error();
   socket.accept();this.socket=socket;this.ready=false;this.seq=null;this.acked=true;
   socket.addEventListener('message',e=>{if(this.socket===socket)this.event(e.data);});
   socket.addEventListener('close',e=>{if(this.socket===socket)this.disconnect([4004,4013,4014].includes(e.code)?300000:12000);});
   socket.addEventListener('error',()=>{if(this.socket===socket)this.disconnect(12000);});
   this.idle=setInterval(()=>{
    const now=Date.now();for(const [id,v] of this.watchers)if(v.expires<=now)this.watchers.delete(id);
    if(!this.watchers.size)this.disconnect(0);
   },7000);
  }catch{this.retryAt=Date.now()+12000;}
  finally{this.connecting=false;}
 }
 disconnect(delay){
  const ws=this.socket;this.socket=null;this.ready=false;clearInterval(this.heartbeat);clearInterval(this.idle);
  if(ws)try{ws.close(1000,'Disconnected');}catch{}
  this.retryAt=Date.now()+delay;
  for(const v of this.watchers.values()){v.media=null;v.asked=0;v.seen=0;}
 }
 event(data){
  let p;try{p=JSON.parse(data);}catch{return;}
  if(p.s!=null)this.seq=p.s;
  const guild=this.env.DISCORD_GUILD_ID;
  if(p.op===10){
   const interval=p.d?.heartbeat_interval;
   if(!Number.isFinite(interval)||interval<1000){this.disconnect(12000);return;}
   this.send(2,{token:this.env.DISCORD_BOT_TOKEN,intents:257,properties:{os:'worker',browser:'VelaVoice',device:'VelaVoice'}});
   this.heartbeat=setInterval(()=>{if(!this.acked){this.disconnect(12000);return;}this.acked=false;this.send(1,this.seq);},interval);
  }else if(p.op===11)this.acked=true;
  else if(p.op===1)this.send(1,this.seq);
  else if(p.op===7||p.op===9)this.disconnect(12000);
  else if(p.t==='GUILD_CREATE'&&p.d?.id===guild){
   this.ready=true;for(const item of p.d.presences||[])this.presence(item);
   this.requestPresence([...this.watchers.keys()]);
  }else if(p.t==='GUILD_DELETE'&&p.d?.id===guild){this.ready=false;for(const v of this.watchers.values())v.media=null;}
  else if(p.t==='PRESENCE_UPDATE'&&p.d?.guild_id===guild)this.presence(p.d);
  else if(p.t==='GUILD_MEMBERS_CHUNK'&&p.d?.guild_id===guild)for(const item of p.d.presences||[])this.presence(item);
 }
}

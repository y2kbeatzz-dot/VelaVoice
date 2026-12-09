'use strict';
const http=require('node:http');
const {createHash,timingSafeEqual}=require('node:crypto');
const {createPresence}=require('./presence.cjs');
const API='https://discord.com/api/v10', id=/^\d{17,20}$/;
const digest=x=>createHash('sha256').update(x).digest();
const bridgeKey=process.env.VELA_BRIDGE_KEY||'';
if(bridgeKey.length<32)throw Error('Missing VELA_BRIDGE_KEY.');
const auth=digest('Bearer '+bridgeKey);
function permitted(req){return timingSafeEqual(auth,digest(req.headers.authorization||''));}
function response(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));
}
async function payload(req){
 let size=0,parts=[];
 for await(const chunk of req){size+=chunk.length;if(size>8192)throw Error('body_limit');parts.push(chunk);}
 return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
function discord(path,init={}){
 const headers=new Headers(init.headers||{});
 headers.set('User-Agent','DiscordBot (https://github.com/y2kbeatzz-dot/VelaVoice, 2.1.0)');
 if(init.body instanceof URLSearchParams)headers.set('Content-Type','application/x-www-form-urlencoded');
 return fetch(API+path,{...init,headers,redirect:'error',signal:AbortSignal.timeout(10000)});
}
function valid(s){return typeof s==='string'&&s.length>=16&&s.length<=250&&!/\s/.test(s);}
function callbackOK(s){
 try{const u=new URL(s);return u.protocol==='https:'&&!u.port&&!u.search&&!u.hash&&!u.username&&!u.password&&u.pathname==='/discord/callback'&&/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(u.hostname);}catch{return false;}
}
async function identify(data,res){
 const {client,secret,bot,guild,code,redirect}=data;
 if(!id.test(client||'')||!id.test(guild||'')||!valid(secret)||!valid(bot)||!valid(code)||!callbackOK(redirect))return response(res,400,{error:'invalid_link_parameters'});
 let access;
 try{
  const result=await discord('/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(client+':'+secret).toString('base64')},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:redirect})});
  if(!result.ok){const e=await result.json().catch(()=>null);return response(res,502,{error:e?.error==='invalid_client'?'oauth_client_rejected':e?.error==='invalid_grant'?'oauth_code_rejected':'oauth_exchange_failed'});}
  access=(await result.json()).access_token;
  if(!valid(access))return response(res,502,{error:'discord_profile_unavailable'});
  const u=await discord('/users/@me',{headers:{Authorization:'Bearer '+access}});
  if(!u.ok)return response(res,502,{error:'discord_profile_unavailable'});
  const user=(await u.json()).id;
  if(!id.test(user||''))return response(res,502,{error:'discord_profile_unavailable'});
  const member=await discord('/guilds/'+guild+'/members/'+user,{headers:{Authorization:'Bot '+bot}});
  if(member.status===401)return response(res,502,{error:'bot_token_rejected'});
  if(member.status===403)return response(res,502,{error:'bot_server_unavailable'});
  if(member.status===404)return response(res,403,{error:'join_required'});
  if(!member.ok)return response(res,502,{error:'discord_membership_unavailable'});
  return response(res,200,{user});
 }catch{return response(res,502,{error:'discord_transport_unavailable'});}
 finally{
  if(access)void discord('/oauth2/token/revoke',{method:'POST',body:new URLSearchParams({client_id:client,client_secret:secret,token:access,token_type_hint:'access_token'})}).catch(()=>{});
 }
}
let profile=null,lastPoll=0;
const leases=new Map();
const sweep=setInterval(()=>{
 const now=Date.now();for(const [user,end] of leases)if(end<=now){profile?.feed.forget(user);leases.delete(user);}
 if(profile&&!leases.size&&now-lastPoll>30000){profile.feed.close();profile=null;}
},10000);
sweep.unref();
function activity(data,res){
 const {bot,guild,user}=data;
 if(!valid(bot)||!id.test(guild||'')||!id.test(user||''))return response(res,400,{error:'invalid_media_parameters'});
 if(!profile||profile.guild!==guild||profile.bot!==bot){profile?.feed.close();leases.clear();profile={guild,bot,feed:createPresence(bot,guild)};}
 const now=Date.now();if(leases.size>=150&&!leases.has(user))return response(res,429,{error:'too_many_active_links'});
 lastPoll=now;leases.set(user,now+30000);
 return response(res,200,{media:profile.feed.watch(user)});
}
let probe={until:0,result:false},probing=null;
async function probeDiscord(){
 if(probe.until>Date.now())return probe.result;
 if(!probing)probing=discord('/gateway').then(r=>r.ok).catch(()=>false).then(result=>{probe={until:Date.now()+60000,result};probing=null;return result;});
 return probing;
}
http.createServer(async(req,res)=>{
 try{
  if(req.method==='GET'&&req.url==='/health')return response(res,200,{ok:true,service:'vela-link-render'});
  if(req.method==='GET'&&req.url==='/health/discord'){const ready=await probeDiscord();return response(res,ready?200:503,{discordReachable:ready});}
  if(!permitted(req))return response(res,401,{error:'unauthorized'});
  if(req.method!=='POST')return response(res,404,{error:'not_found'});
  if(req.url==='/v1/discord/verify')return await identify(await payload(req),res);
  if(req.url==='/v1/discord/media')return activity(await payload(req),res);
  return response(res,404,{error:'not_found'});
 }catch{return response(res,400,{error:'invalid_request'});}
}).listen(Number(process.env.PORT)||10000,'0.0.0.0');

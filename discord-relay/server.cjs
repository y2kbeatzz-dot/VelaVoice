'use strict';
const http=require('node:http');
const {randomBytes,createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {createPresence}=require('./presence.cjs');
const idPattern=/^\d{17,20}$/;
const keyPattern=/^[A-Za-z0-9_-]{43}$/;
const key=()=>randomBytes(32).toString('base64url');
const digest=value=>createHash('sha256').update(value).digest('hex');
const API='https://discord.com/api/v10';
const SESSION_MS=90*24*60*60*1000;
function createServer({clientId,clientSecret,botToken,guildId,origin,dbPath=':memory:',fetcher=fetch,now=Date.now,presence}){
 const db=new DatabaseSync(dbPath);
 db.exec('CREATE TABLE IF NOT EXISTS devices (token TEXT PRIMARY KEY, user TEXT NOT NULL, expires INTEGER NOT NULL)');
 const add=db.prepare('INSERT INTO devices VALUES (?,?,?)');
 const validated=db.prepare('SELECT user FROM devices WHERE token=? AND expires>?');
 const remove=db.prepare('DELETE FROM devices WHERE token=?');
 const purge=db.prepare('DELETE FROM devices WHERE expires<=?');
 const attempts=new Map(),states=new Map();
 const target=new URL(origin);
 if(target.protocol!=='https:'||target.username||target.password||target.pathname!=='/'||target.search||target.hash)throw Error('Set the published HTTPS origin.');
 const callback=new URL('/discord/callback',target).href;
 const relay=presence||createPresence(botToken,guildId);
 function clean(){
  for(const [k,v] of attempts)if(v.expires<=now()){attempts.delete(k);states.delete(v.state);}
  purge.run(now());
 }
 function send(res,status,data,type='application/json; charset=utf-8'){
  res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"});res.end(type.startsWith('application/json')?JSON.stringify(data):data);
 }
 function tokenOf(req){const value=req.headers.authorization||'';const m=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(value);return m?m[1]:null;}
 async function discord(path,init){
  return fetcher(API+path,{...init,redirect:'error',signal:AbortSignal.timeout(8000)});
 }
 function oauthForm(values){return new URLSearchParams({client_id:clientId,client_secret:clientSecret,...values});}
 async function callbackHandler(url,res){
  const state=url.searchParams.get('state')||'',code=url.searchParams.get('code')||'';
  const attemptKey=keyPattern.test(state)?states.get(state):null;
  const attempt=attemptKey&&attempts.get(attemptKey);
  if(!attempt||attempt.expires<=now())return send(res,400,'This connection link expired. Start again from VelaVoice.','text/plain; charset=utf-8');
  states.delete(state);
  if(!code||code.length>512){attempt.error='authorization_declined';return send(res,400,'Discord was not connected. Return to VelaVoice.','text/plain; charset=utf-8')}
  let access;
  try{
   const t=await discord('/oauth2/token',{method:'POST',body:oauthForm({grant_type:'authorization_code',code,redirect_uri:callback})});
   if(!t.ok)throw Error();
   access=(await t.json()).access_token;
   if(typeof access!=='string')throw Error();
   const u=await discord('/users/@me',{headers:{Authorization:'Bearer '+access}});
   if(!u.ok)throw Error();
   const user=(await u.json()).id;
   if(typeof user!=='string'||!idPattern.test(user))throw Error();
   const member=await discord('/guilds/'+guildId+'/members/'+user,{headers:{Authorization:'Bot '+botToken}});
   if(member.status===404){attempt.error='join_required';return send(res,403,'Join the VelaVoice test server, then try Connect Discord again.','text/plain; charset=utf-8')}
   if(!member.ok)throw Error();
   attempt.user=user;return send(res,200,'Discord connected. You can return to VelaVoice.','text/plain; charset=utf-8');
  }catch{attempt.error='discord_unavailable';return send(res,502,'Discord could not connect. Try again from VelaVoice.','text/plain; charset=utf-8')}
  finally{if(access)void discord('/oauth2/token/revoke',{method:'POST',body:oauthForm({token:access,token_type_hint:'access_token'})}).catch(()=>{});}
 }
 const server=http.createServer(async(req,res)=>{
  try{
   clean();
   const url=new URL(req.url,'http://localhost'), path=url.pathname;
   if(req.method==='GET'&&path==='/health')return send(res,200,{ok:true});
   if(req.method==='POST'&&path==='/v1/link/start'){
    if(attempts.size>=250)return send(res,429,{error:'try_again'});
    const state=key(),pollKey=key(),attemptKey=digest(pollKey);
    attempts.set(attemptKey,{state,expires:now()+5*60000});states.set(state,attemptKey);
    const authorization=new URL('https://discord.com/oauth2/authorize');
    authorization.search=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:callback,scope:'identify',state,prompt:'consent'});
    return send(res,201,{authorization:authorization.href,pollKey,expiresIn:300});
   }
   if(req.method==='GET'&&path==='/discord/callback')return await callbackHandler(url,res);
   if(req.method==='POST'&&path==='/v1/link/finish'){
    const token=tokenOf(req),h=token&&digest(token),a=h&&attempts.get(h);
    if(!a)return send(res,404,{error:'link_expired'});
    if(a.error){attempts.delete(h);return send(res,409,{error:a.error});}
    if(!a.user)return send(res,202,{pending:true});
    const deviceKey=key();add.run(digest(deviceKey),a.user,now()+SESSION_MS);
    attempts.delete(h);return send(res,200,{deviceKey});
   }
   if(path==='/v1/media'||path==='/v1/device'){
    const token=tokenOf(req),h=token&&digest(token),device=h&&validated.get(h,now());
    if(!device)return send(res,401,{error:'not_linked'});
    if(req.method==='GET'&&path==='/v1/media')return send(res,200,{media:relay.watch(device.user)});
    if(req.method==='DELETE'&&path==='/v1/device'){remove.run(h);relay.forget(device.user);return send(res,200,{ok:true});}
   }
   return send(res,404,{error:'not_found'});
  }catch{if(!res.headersSent)send(res,500,{error:'temporarily_unavailable'});else res.end();}
 });
 server.on('close',()=>{relay.close();db.close();});
 return server;
}
if(require.main===module){
 const {DISCORD_CLIENT_ID:clientId,DISCORD_CLIENT_SECRET:clientSecret,DISCORD_BOT_TOKEN:botToken,DISCORD_GUILD_ID:guildId,PUBLIC_ORIGIN:origin,DATA_PATH:dbPath,PORT}=process.env;
 if(!idPattern.test(clientId||'')||!idPattern.test(guildId||'')||!clientSecret||!botToken||!origin||!dbPath)throw Error('Configure the Discord application, test server, HTTPS origin and persistent data path.');
 createServer({clientId,clientSecret,botToken,guildId,origin,dbPath}).listen(Number(PORT)||8080,'0.0.0.0');
}
module.exports={createServer};

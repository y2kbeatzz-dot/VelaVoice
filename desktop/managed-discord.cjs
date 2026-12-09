'use strict';
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https'),tls=require('node:tls'),crypto=require('node:crypto');
function localProfile(raw){
 if(typeof raw!=='object'||raw===null||!/^[a-f0-9]{64}$/.test(raw.pin||''))throw Error('Invalid Mac certificate fingerprint.');
 const u=new URL(raw.origin);
 if(u.protocol!=='https:'||u.port!=='47281'||u.pathname!=='/'||u.username||u.password||u.search||u.hash||
 !/^(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2[0-9]|3[01])\.\d+\.\d+)$/.test(u.hostname))throw Error('Invalid private Mac address.');
 return {origin:u.origin,pin:raw.pin};
}
function localRequest(profile,p,m,key){
 return new Promise((resolve,reject)=>{
  const url=new URL(p,profile.origin), agent=new https.Agent({keepAlive:false});
  agent.createConnection=(opts,done)=>{
   let completed=false;
   const finish=(error,socket)=>{if(completed)return;completed=true;done(error,socket)};
   // Do not give HTTP a socket until the TLS leaf matches the user's pairing code.
   const sock=tls.connect({host:url.hostname,port:Number(url.port),rejectUnauthorized:false,minVersion:'TLSv1.2'});
   sock.setTimeout(7000,()=>{finish(Error('Mac TLS connection timed out.'));sock.destroy()});
   sock.once('error',e=>finish(e));
   sock.once('secureConnect',()=>{
    const c=sock.getPeerCertificate(),now=Date.now();
    const actual=c?.raw?crypto.createHash('sha256').update(c.raw).digest():Buffer.alloc(0);
    if(actual.length!==32||!crypto.timingSafeEqual(actual,Buffer.from(profile.pin,'hex'))||!(Date.parse(c.valid_from)<=now&&Date.parse(c.valid_to)>now)){
     finish(Error('The Mac’s certificate does not match this code.'));sock.destroy();return;
    }
    sock.setTimeout(0);finish(null,sock);
   });
  };
  const req=https.request(url,{method:m,agent,headers:{Authorization:'Bearer '+key,Accept:'application/json'}},res=>{
   let chunks=[],size=0;res.on('data',chunk=>{size+=chunk.length;if(size>8192){req.destroy(Error('Unexpected Vela Link response.'));return;}chunks.push(chunk);});
   res.on('error',reject);
   res.on('end',()=>{try{resolve([res.statusCode,JSON.parse(Buffer.concat(chunks).toString('utf8'))])}catch(e){reject(e)}});
  });
  req.setTimeout(7000,()=>req.destroy(Error('Mac relay timed out.')));req.on('error',reject);req.end();
 });
}

const validKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
function managedDiscord({origin,app,safeStorage,shell,fetcher=fetch}){
 let url=null;try{const parsed=new URL(origin);if(parsed.protocol==='https:'&&!parsed.username&&!parsed.password&&parsed.pathname==='/'&&!parsed.search&&!parsed.hash)url=parsed;}catch{}
 let session=null,loaded=false,pollKey=null,local=null;
 const useStorage=()=>safeStorage?.isEncryptionAvailable()&&safeStorage.getSelectedStorageBackend?.()!=='basic_text';
 const file=()=>path.join(app.getPath('userData'),'discord-link.bin');
 function load(){
  if(loaded)return;loaded=true;
  if(useStorage())try{const value=safeStorage.decryptString(fs.readFileSync(file()));if(validKey(value))session=value;else {const saved=JSON.parse(value);if(validKey(saved.key)){local=localProfile(saved.local);session=saved.key;}}}catch{}
 }
 const state=()=>{load();return {available:!!url||!!local,linked:!!session,canRemember:!!useStorage()};};
 function clear(){session=null;local=null;try{fs.rmSync(file(),{force:true});}catch{}}
 async function req(p,m='GET',key){
  if(local)return localRequest(local,p,m,key);
  if(!url)throw Error('Discord linking is not live yet.');
  const headers={Accept:'application/json'};if(key)headers.Authorization='Bearer '+key;
  const r=await fetcher(new URL(p,url),{method:m,headers,redirect:'error',signal:AbortSignal.timeout(7000)});
  return [r.status,await r.json()];
 }
 async function begin(){
  const [s,data]=await req('/v1/link/start','POST');
  if(s!==201||!validKey(data.pollKey))throw Error('Could not start the Discord link.');
  const link=new URL(data.authorization);
  if(link.origin!=='https://discord.com'||link.pathname!=='/oauth2/authorize'||link.username||link.password)throw Error('Invalid Discord sign-in link.');
  await shell.openExternal(link.href);pollKey=data.pollKey;
 }
 async function finish(){
  if(!pollKey)return {pending:false,...state()};
  const attempt=pollKey,[s,data]=await req('/v1/link/finish','POST',attempt);
  if(attempt!==pollKey)return {pending:false,...state()};
  if(s===202)return {pending:true,...state()};
  pollKey=null;
  if(s!==200||!validKey(data.deviceKey))throw Error(data.error==='join_required'?'Join the VelaVoice Discord server first.':'Discord linking didn’t finish. Try again.');
  clear();session=data.deviceKey;
  if(useStorage()){
   const f=file(),temp=f+'.new';
   fs.writeFileSync(temp,safeStorage.encryptString(session),{mode:0o600});
   fs.renameSync(temp,f);
  }
  return {pending:false,...state()};
 }
 async function media(){
  load();if((!url&&!local)||!session)return {...state(),media:null};
  const [s,data]=await req('/v1/media','GET',session);
  if(s===401)clear();
  const value=s===200&&data.media&&['Listening to','Watching'].includes(data.media.label)&&typeof data.media.text==='string'?data.media:null;
  return {...state(),media:value};
 }
 async function unlink(){
  load();pollKey=null;
  if(session){const [s]=await req('/v1/device','DELETE',session);if(![200,401].includes(s))throw Error('Media sharing is off. Try unlinking again when connected.');}
  clear();
 }
 async function pair(code){
  load();
  if(session)throw Error('Unlink the current device first.');
  if(typeof code!=='string'||!code.startsWith('VELALINK1.')||code.length>1000)throw Error('Paste the one-time Mac code.');
  const decoded=JSON.parse(Buffer.from(code.slice(10),'base64url').toString('utf8'));
  const profile=localProfile(decoded);
  if(!validKey(decoded.pair))throw Error('Paste a valid Mac code.');
  const [s,data]=await localRequest(profile,'/v1/local/pair','POST',decoded.pair);
  if(s!==200||!validKey(data.deviceKey))throw Error('Make a fresh pairing code on Mac and try again.');
  local=profile;session=data.deviceKey;
  if(useStorage()){
   const f=file(),temp=f+'.new';
   fs.writeFileSync(temp,safeStorage.encryptString(JSON.stringify({key:session,local})),{mode:0o600});
   fs.renameSync(temp,f);
  }
  return state();
 }
 return {state,begin,finish,media,unlink,pair,cancel:()=>{pollKey=null;}};
}
module.exports={managedDiscord,localRequest,localProfile};

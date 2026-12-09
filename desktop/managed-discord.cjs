'use strict';
const fs=require('node:fs');
const path=require('node:path');
const validKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
function managedDiscord({origin,app,safeStorage,shell,fetcher=fetch}){
 let url=null;try{const parsed=new URL(origin);if(parsed.protocol==='https:'&&!parsed.username&&!parsed.password&&parsed.pathname==='/'&&!parsed.search&&!parsed.hash)url=parsed;}catch{}
 let session=null,loaded=false,pollKey=null,seenKey='',seenAt=0,lastMediaPoll=null;
 const timed=/^\d+(?::\d{2}){1,2}\/\d+(?::\d{2}){1,2} · /;
 function clearMedia(){seenKey='';seenAt=0;lastMediaPoll=null;}
 function display(value){
  const now=performance.now();
  if(!value){clearMedia();return null;}
  const key=value.label+'\n'+value.text.replace(timed,'');
  if(key!==seenKey||lastMediaPoll===null||now-lastMediaPoll>15000){seenKey=key;seenAt=now;}
  lastMediaPoll=now;
  if(timed.test(value.text))return value;
  const secs=Math.floor((now-seenAt)/1000);
  const elapsed=Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
  return {...value,text:'Seen '+elapsed+' · '+value.text};
 }
 const useStorage=()=>safeStorage?.isEncryptionAvailable()&&safeStorage.getSelectedStorageBackend?.()!=='basic_text';
 const file=()=>path.join(app.getPath('userData'),'discord-link.bin');
 function load(){
  if(loaded)return;loaded=true;
  if(useStorage())try{const value=safeStorage.decryptString(fs.readFileSync(file()));if(validKey(value))session=value;}catch{}
 }
 const state=()=>{load();return {available:!!url,linked:!!session,canRemember:!!useStorage()};};
 function clear(){session=null;try{fs.rmSync(file(),{force:true});}catch{}}
 async function req(p,m='GET',key){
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
  load();if(!url||!session)return {...state(),media:null};
  const [s,data]=await req('/v1/media','GET',session);
  if(s===401)clear();
  const value=s===200&&data.media&&['Listening to','Watching'].includes(data.media.label)&&typeof data.media.text==='string'?data.media:null;
  return {...state(),media:display(value)};
 }
 async function unlink(){
  load();pollKey=null;
  if(session){const [s]=await req('/v1/device','DELETE',session);if(![200,401].includes(s))throw Error('Media sharing is off. Try unlinking again when connected.');}
  clear();
 }
 return {state,begin,finish,media,unlink,cancel:()=>{pollKey=null;}};
}
module.exports={managedDiscord};

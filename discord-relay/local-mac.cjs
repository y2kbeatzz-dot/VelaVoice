'use strict';
const https=require('node:https');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {X509Certificate,randomBytes,createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {createPresence}=require('./presence.cjs');
const root=process.env.VELA_LINK_HOME||path.join(os.homedir(),'Library','Application Support','Vela Link');
const port=47281;
const file=n=>path.join(root,n);
const digest=value=>createHash('sha256').update(value).digest('hex');
const nonce=()=>randomBytes(32).toString('base64url');
const tokenOf=req=>/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization||'')?.[1];
const validId=id=>typeof id==='string'&&/^\d{17,20}$/.test(id);
const DEVICE_MS=90*86400*1000;
function keychain(){
 return execFileSync('/usr/bin/security',['find-generic-password','-s','Vela Link Discord Bot','-a',os.userInfo().username,'-w'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
}
function db(){
 const d=new DatabaseSync(file('links.sqlite'));
 d.exec('CREATE TABLE IF NOT EXISTS links (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL, kind TEXT NOT NULL)');
 return d;
}
function prepare(){
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 if(!fs.existsSync(file('server-key.pem'))||!fs.existsSync(file('server.pem'))){
  execFileSync('/usr/bin/openssl',['req','-new','-x509','-newkey','rsa:2048','-nodes','-days','730','-subj','/CN=Vela Link on this Mac','-keyout',file('server-key.pem'),'-out',file('server.pem')],{stdio:'ignore'});
  fs.chmodSync(file('server-key.pem'),0o600);
 }
}
function privateAddress(){
 const i=os.networkInterfaces();
 const list=[...(i.en0||[]),...Object.values(i).flat()];
 return list.find(x=>x.family==='IPv4'&&!x.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address))?.address;
}
function makePairCode(){
 const address=privateAddress();
 if(!address)throw Error('Connect this Mac and your headset to the same private Wi-Fi first.');
 const d=db(),pair=nonce(),expires=Date.now()+300000;
 d.prepare("DELETE FROM links WHERE kind='pair' OR expires<=?").run(Date.now());
 d.prepare("INSERT INTO links VALUES (?,?,'pair')").run(digest(pair),expires);d.close();
 const pem=fs.readFileSync(file('server.pem'));
 const pin=digest(new X509Certificate(pem).raw);
 return 'VELALINK1.'+Buffer.from(JSON.stringify({origin:'https://'+address+':'+port,pin,pair})).toString('base64url');
}
function reply(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 res.end(JSON.stringify(data));
}
function makeHandler({d,owner,presence,now=Date.now}){
 return (req,res)=>{
  try{
   const route=new URL(req.url,'https://localhost').pathname;
   if(req.method==='GET'&&route==='/health')return reply(res,200,{ok:true,service:'vela-link-local'});
   const token=tokenOf(req);if(!token)return reply(res,401,{error:'not_linked'});
   const h=digest(token);
   if(req.method==='POST'&&route==='/v1/local/pair'){
    const used=d.prepare("DELETE FROM links WHERE hash=? AND kind='pair' AND expires>? RETURNING hash").get(h,now());
    if(!used)return reply(res,401,{error:'pair_expired'});
    const deviceKey=nonce();d.prepare("INSERT INTO links VALUES (?,?,'device')").run(digest(deviceKey),now()+DEVICE_MS);
    return reply(res,200,{deviceKey});
   }
   const valid=d.prepare("SELECT 1 FROM links WHERE hash=? AND kind='device' AND expires>?").get(h,now());
   if(!valid)return reply(res,401,{error:'not_linked'});
   if(req.method==='GET'&&route==='/v1/media')return reply(res,200,{media:presence.watch(owner)});
   if(req.method==='DELETE'&&route==='/v1/device'){
    d.prepare('DELETE FROM links WHERE hash=?').run(h);return reply(res,200,{ok:true});
   }
   return reply(res,404,{error:'not_found'});
  }catch{return reply(res,500,{error:'unavailable'});}
 };
}
async function serve(){
 const {guild}=JSON.parse(fs.readFileSync(file('settings.json'),'utf8'));
 if(!validId(guild))throw Error('The Discord server ID is not configured.');
 const bot=keychain();if(!bot)throw Error('The Vela Link bot credential is not in your Mac Keychain.');
 const response=await fetch('https://discord.com/api/v10/guilds/'+guild,{headers:{Authorization:'Bot '+bot},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error('Discord could not verify the server. Check that Vela Link is installed in it and its Keychain token is current.');
 const data=await response.json();
 if(data.id!==guild||!validId(data.owner_id))throw Error('Discord did not return a verified server owner.');
 const owner=data.owner_id,d=db(),presence=createPresence(bot,guild);
 d.prepare('DELETE FROM links WHERE expires<=?').run(Date.now());
 const server=https.createServer({key:fs.readFileSync(file('server-key.pem')),cert:fs.readFileSync(file('server.pem')),minVersion:'TLSv1.2',requestTimeout:10000},makeHandler({d,owner,presence}));
 server.listen(port,'0.0.0.0',()=>console.log('Vela Link is ready on the private network. Run the pair command to connect a device.'));
 for(const s of ['SIGTERM','SIGINT'])process.once(s,()=>{presence.close();server.close(()=>{d.close();process.exit(0);});});
}
if(require.main===module){
 process.umask(0o077);
 Promise.resolve().then(()=>{
  prepare();
  if(process.argv[2]==='pair'){console.log(makePairCode());return;}
  if(process.argv[2]==='configure'){
   const guild=process.argv[3];if(!validId(guild))throw Error('Set the numeric Discord server ID.');
   fs.writeFileSync(file('settings.json'),JSON.stringify({guild}),{mode:0o600});return;
  }
  return serve();
 }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={makeHandler,nonce,digest};

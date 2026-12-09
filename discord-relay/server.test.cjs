const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('./server.cjs');
const {mediaOf}=require('./presence.cjs');

test('link via verified own OAuth session; separate browser and device keys; unlink invalidates',async t=>{
 const user='123456789012345678',guild='223456789012345678';
 const requests=[],watched=[];
 const fake=async(url,options)=>{
  requests.push([url,options]);
  if(url.endsWith('/oauth2/token'))return Response.json({access_token:'mock-oauth'});
  if(url.endsWith('/oauth2/token/revoke'))return Response.json({});
  if(url.endsWith('/users/@me')){assert.equal(options.headers.Authorization,'Bearer mock-oauth');return Response.json({id:user});}
  if(url.endsWith('/guilds/'+guild+'/members/'+user))return Response.json({});
  throw Error('unexpected request');
 };
 const server=createServer({clientId:'323456789012345678',clientSecret:'mock-client',botToken:'mock-bot',guildId:guild,origin:'https://test.invalid',fetcher:fake,presence:{watch:id=>{watched.push(id);return {label:'Watching',text:'Example clip'}},forget(){},close(){}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const base='http://127.0.0.1:'+server.address().port;
 const request=(path,method='GET',key)=>fetch(base+path,{method,headers:key?{Authorization:'Bearer '+key}:{}});
 const start=await request('/v1/link/start','POST');assert.equal(start.status,201);
 const link=await start.json(), url=new URL(link.authorization);
 assert.equal(url.origin,'https://discord.com');assert.equal(url.searchParams.get('scope'),'identify');
 const state=url.searchParams.get('state');assert.notEqual(state,link.pollKey);
 assert.equal((await request('/v1/link/finish','POST',state)).status,404);
 assert.equal((await request('/v1/link/finish','POST',link.pollKey)).status,202);
 assert.equal((await request('/discord/callback?code=mock&state=bad')).status,400);
 assert.equal((await request('/discord/callback?code=mock&state='+state)).status,200);
 assert.equal((await request('/discord/callback?code=mock&state='+state)).status,400);
 const device=(await (await request('/v1/link/finish','POST',link.pollKey)).json()).deviceKey;
 assert.equal((await request('/v1/link/finish','POST',link.pollKey)).status,404);
 assert.equal((await request('/v1/media','GET',link.pollKey)).status,401);
 assert.deepEqual(await (await request('/v1/media','GET',device)).json(),{media:{label:'Watching',text:'Example clip'}});
 assert.deepEqual(watched,[user]);
 assert.equal((await request('/v1/device','DELETE',device)).status,200);
 assert.equal((await request('/v1/media','GET',device)).status,401);
 assert.ok(requests.some(([url])=>url.endsWith('/oauth2/token/revoke')));
});
test('ignores games, streaming, and custom text',()=>{
 assert.equal(mediaOf([{type:0,name:'VRChat'},{type:1,name:'Game'},{type:4,name:'Custom'}]),null);
 assert.deepEqual(mediaOf([{type:2,name:'Spotify',details:'Track'}]),{label:'Listening to',text:'Track'});
});

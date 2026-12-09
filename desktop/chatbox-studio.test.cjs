const {test}=require('node:test');
const assert=require('node:assert/strict');
const {format,rotate}=require('./chatbox-format.js');
const {selectMedia,createFeed}=require('./discord-media.cjs');
test('renders mood, clock, custom status, media, then reply',()=>{
 assert.equal(format({mood:'🙂 Doing okay',time:'3:42 PM',status:'Mic off',media:{label:'Listening to',text:'Bad Boy'},reply:'Yep!'}),"I'm feeling: 🙂 Doing okay\nMy time: 3:42 PM\nStatus: Mic off\nListening to: Bad Boy\nYep!");
 assert.equal(format({status:'Mic off\nCome say hi'}),'Status: Mic off Come say hi');
});
test('rotates typed messages or pins the first',()=>{
 assert.equal(rotate(['one','two'],20,19999),'one');
 assert.equal(rotate(['one','two'],20,20000),'two');
 assert.equal(rotate(['one','two'],20,40000),'one');
 assert.equal(rotate(['one','two'],0,40000),'one');
 assert.equal(rotate([],20,40000),'');
});
test('fit OSC limits without cutting composed emoji or losing the reply',()=>{
 const long='🧑🏿‍🎤'.repeat(100);
 const out=format({mood:long,time:'3:42 PM',status:long,media:{label:'Watching',text:long},reply:'Got it'});
 assert.ok(out.length<=144);
 assert.equal(out.split('\n').length,5);
 assert.ok(out.endsWith('\nGot it'));
 for(const line of out.split('\n')) if(line.includes('🧑')) assert.match(line,/^(?:[^:]+: )?(?:🧑🏿‍🎤)+…?$/u);
});
test('allow only Discord Listening and Watching',()=>{
 assert.equal(selectMedia([{type:0,name:'YouTube'},{type:0,name:'VRChat'},{type:1,name:'Game'},{type:4,name:'Custom'}]),null);
 assert.deepEqual(selectMedia([{type:3,name:'YouTube',details:'Bad Boy'}]),{label:'Watching',text:'Bad Boy'});
 assert.deepEqual(selectMedia([{type:2,name:'Spotify',details:'Song'}]),{label:'Listening to',text:'Song'});
});
test('consume only the selected person in the selected server and clear media when it ends',()=>{
 let socket;
 class Mock {
  constructor(){socket=this;this.handlers={}}
  addEventListener(k,f){this.handlers[k]=f}
  emit(p){this.handlers.message({data:JSON.stringify(p)})}
  close(){this.handlers.close({code:1000})}
 }
 const userId='123456789012345678',guildId='876543210987654321';
 const feed=createFeed({token:'test-fixture',userId,guildId,Socket:Mock});
 feed.start();
 const presence=(id,server,activities)=>socket.emit({t:'PRESENCE_UPDATE',d:{user:{id},guild_id:server,activities}});
 const act=[{type:2,name:'Spotify',details:'Song'}];
 presence(userId,'123',act);presence('456',guildId,act);
 assert.equal(feed.get().media,null);
 presence(userId,guildId,act);
 assert.equal(feed.get().media.text,'Song');
 presence(userId,guildId,[{type:0,name:'VRChat'}]);
 assert.equal(feed.get().media,null);
 feed.close();
});

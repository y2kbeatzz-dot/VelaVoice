const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const dgram=require('node:dgram');
const Module=require('node:module');
const code=fs.readFileSync(path.join(__dirname,'quick-board.js'),'utf8');

function boot(storage=new Map()){
 let tick;let now=100000;const posts=[];
 const node=id=>({id,children:[],value:'',attrs:{},append(...x){this.children.push(...x);},replaceChildren(){this.children=[]},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){(this.events??={})[k]=f},focus(){},showModal(){this.open=true},close(){this.open=false}});
 const map=new Map(), el=id=>{if(!map.has(id))map.set(id,node(id));return map.get(id)};
 el('host').value='127.0.0.1';el('port').value='9000';
 const send=async text=>{const prepared=ctx.window.velaMoodReply?.prepare(text);posts.push(['once',prepared?.payload??text]);if(prepared)ctx.window.velaMoodReply.sent(prepared)};
 const ctx={document:{getElementById:el,createElement:node,createTextNode:s=>s},window:{addEventListener(){},crystal:{send:async(host,port,text)=>{posts.push(['mood',text]);}}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},send,
   Date:{now:()=>now},setInterval:f=>(tick=f,1),clearInterval:()=>{tick=null}};
 vm.runInNewContext(code,ctx);
 return {el,posts,storage,tick:async(ms=3000)=>{now+=ms;await tick?.()}};
}
test('replies stay under the active mood, then expire without stopping the mood',async()=>{
 const {el,posts,tick}=boot();
 assert.equal(el('qb-replies').children.length,6);
 assert.equal(el('qb-moods').children.length,5);
 assert.equal(el('qb-stop').disabled,true);
 el('qb-moods').children[3].onclick();await new Promise(setImmediate);
 assert.deepEqual(posts,[['mood','😔 I’m having a rough day.']]);
 await tick();assert.equal(posts.length,2);
 assert.equal(el('qb-extra').children.length,7);
 await el('qb-replies').children[0].onclick();
 const layered='😔 I’m having a rough day.\n✅ Yes.';
 assert.deepEqual(posts.at(-1),['once',layered]);
 await tick();assert.deepEqual(posts.at(-1),['mood',layered]);
 await tick();assert.deepEqual(posts.at(-1),['mood',layered]);
 await tick();assert.deepEqual(posts.at(-1),['mood','😔 I’m having a rough day.']);
 const n=posts.length;el('qb-stop').onclick();await tick(18000);assert.equal(posts.length,n);
});
test('editing never sends; saved wording and emoji survive reopening',async()=>{
 const b=boot();b.el('qb-edit').onclick();b.el('qb-replies').children[5].onclick();
 assert.equal(b.el('qb-editor').open,true);assert.equal(b.posts.length,0);
 b.el('qb-label').value='Give me a minute';b.el('qb-emoji').value='🌙';b.el('qb-message').value='Give me a minute please.';
 b.el('qb-form').onsubmit({preventDefault(){}});
 assert.equal(b.posts.length,0);
 const c=boot(b.storage);await c.el('qb-replies').children[5].onclick();assert.deepEqual(c.posts,[['once','🌙 Give me a minute please.']]);
});
test('OSC bridge sends a UTF-8 emoji packet with notifications disabled',async t=>{
 const handlers={};const load=Module._load;
 Module._load=function(name,...args){if(name==='electron')return {app:{whenReady:()=>new Promise(()=>{}),on(){}},BrowserWindow:class{},ipcMain:{handle:(name,handler)=>{handlers[name]=handler}}};return load.call(this,name,...args)};
 try{require('./main.cjs')}finally{Module._load=load}
 const sock=dgram.createSocket('udp4');t.after(()=>sock.close());
 await new Promise(resolve=>sock.bind(0,'127.0.0.1',resolve));
 const payload='😔 Rough day';
 const incoming=new Promise(resolve=>sock.once('message',resolve));
 await handlers.send({},'127.0.0.1',sock.address().port,payload);
 const buf=await incoming;let offset=0;
 function read(){const end=buf.indexOf(0,offset);assert.ok(end>=offset);const s=buf.toString('utf8',offset,end);offset=Math.ceil((end+1)/4)*4;return s}
 assert.equal(read(),'/chatbox/input');assert.equal(read(),',sTF');assert.equal(read(),payload);
 await assert.rejects(handlers.send({},'127.0.0.1',sock.address().port,'x'.repeat(145)),/144/);
});

test('very long edits keep two valid Chatbox lines and never split a Unicode code point',async()=>{
 const data=new Map([['vela.quickBoard.v1',JSON.stringify({rough:{label:'Long mood',emoji:'😔',message:'🌙'.repeat(130)},yes:{label:'Long reply',emoji:'✅',message:'💚'.repeat(130)}})]]);
 const {el,posts}=boot(data);
 el('qb-moods').children[3].onclick();await new Promise(setImmediate);
 await el('qb-replies').children[0].onclick();
 const payload=posts.at(-1)[1];assert.equal([...payload].length,144);
 assert.equal(payload.split('\n').length,2);
 assert.ok(payload.split('\n')[1].startsWith('✅'));
});

const $=id=>document.getElementById(id);const defaults=['Hello!','Yes','No','Thank you','I need a break','I am nonverbal','Please give me a moment','Goodbye!'];let phrases;try{phrases=JSON.parse(localStorage.getItem('phrases'))||defaults}catch{phrases=defaults} $('host').value=localStorage.getItem('host')||'127.0.0.1';$('port').value=localStorage.getItem('port')||9000;async function send(text,output=$('status')){
 const host=$('host').value.trim(),port=Number($('port').value);
 try{
  localStorage.setItem('host',host);localStorage.setItem('port',String(port));
  let ctx=window.velaMoodReply?.prepare(text);
  let result;
  try{result=await window.crystal.send(host,port,ctx?.payload??text)}
  catch(e){
   if(!ctx||!/please wait/i.test(e.message))throw e;
   await new Promise(resolve=>setTimeout(resolve,1550));
   if(host!==$('host').value.trim()||port!==Number($('port').value))return;
   ctx=window.velaMoodReply?.prepare(text);
   result=await window.crystal.send(host,port,ctx?.payload??text);
  }
  if(ctx)window.velaMoodReply?.sent(ctx);output.textContent=result;
 }catch(e){output.textContent=e.message}
}function render(){ $('phrases').replaceChildren();phrases.forEach((p,i)=>{const div=document.createElement('div'),b=document.createElement('button'),d=document.createElement('button');b.textContent=p;b.onclick=()=>send(p);d.textContent='×';d.setAttribute('aria-label','Remove '+p);d.onclick=()=>{phrases.splice(i,1);save()};div.append(b,d);$('phrases').append(div)})}function save(){localStorage.setItem('phrases',JSON.stringify(phrases));render()}$('send').onclick=()=>send($('message').value);$('add').onclick=()=>{const p=$('message').value.trim();if(p&&!phrases.includes(p)){phrases.push(p);save();$('status').textContent='Phrase saved.'}};render();
$('discover').onclick=async()=>{const b=$('discover'),list=$('devices');b.disabled=true;list.textContent='Searching local network…';try{const devices=await window.crystal.discover();list.replaceChildren();if(!devices.length)list.textContent='No VRChat services found. Enable OSC, check Wi-Fi and firewall, or enter an IP manually.';for(const device of devices){const choice=document.createElement('button');choice.textContent=device.name+' · '+device.host;choice.onclick=()=>{$('host').value=device.host;$('port').value=device.port;localStorage.setItem('host',device.host);localStorage.setItem('port',device.port);$('status').textContent='Device selected; send a message to test.'};list.append(choice)}}catch(e){list.textContent='Discovery failed: '+e.message}finally{b.disabled=false}};
$('edit').onclick=()=>{const on=document.body.classList.toggle('editing');$('edit').setAttribute('aria-pressed',String(on));$('edit').textContent=on?'Done editing':'Edit phrases'};
$('message').addEventListener('input',()=>{$('count').textContent=Array.from($('message').value).length+' / 144'});
$('textsize').value=localStorage.getItem('textsize')||'17';function applySize(){document.documentElement.style.setProperty('--size',$('textsize').value+'px');localStorage.setItem('textsize',$('textsize').value)}$('textsize').onchange=applySize;applySize();$('motion').checked=localStorage.getItem('reduceMotion')==='true';function applyMotion(){document.body.classList.toggle('reduce-motion',$('motion').checked);localStorage.setItem('reduceMotion',String($('motion').checked))}$('motion').onchange=applyMotion;applyMotion();
const systemDark=window.matchMedia('(prefers-color-scheme: dark)');const theme=$('theme');theme.value=localStorage.getItem('theme')||'system';if(!theme.value)theme.value='system';function applyTheme(){document.documentElement.dataset.theme=theme.value==='system'?(systemDark.matches?'dark':'light'):theme.value;localStorage.setItem('theme',theme.value)}theme.onchange=applyTheme;systemDark.addEventListener('change',applyTheme);applyTheme();

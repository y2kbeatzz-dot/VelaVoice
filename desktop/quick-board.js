(() => {
  const E = id => document.getElementById(id);
  const starter = [["yes","Yes","✅","Yes."],["maybe","Maybe","🤔","Maybe."],["no","No","❌","No."],["thanks","Thank you","💚","Thank you!"],["unsure","I don’t know","🤷","I don’t know."],["sorry","I’m sorry","🙏","I’m sorry."],["great","Great day","😄","I’m having a great day."],["good","Good day","🙂","I’m having a good day."],["okay","Doing okay","😐","I’m doing okay."],["rough","Rough day","😔","I’m having a rough day."],["space","Need space","🫶","I need a little space right now."],["listen","Listening","🎧","I’m listening, just not talking."],["low","Low energy","🪫","I’m low on energy today."],["overwhelmed","Overstimulated","🫧","I’m overstimulated and need things a little quieter."],["break","Taking a break","☕","I’m taking a short break."],["chat","Up for chatting","💬","I’m up for chatting."],["quiet","Quiet tonight","🌙","I’m around, just quiet tonight."],["checkin","Check in on me","💛","I could use a little check-in today."]].map(([id,label,emoji,message],i)=>({id,label,emoji,message,mood:i>=6}));
  const key = 'vela.quickBoard.v1';
  let stored; try { stored=JSON.parse(localStorage.getItem(key)||'{}'); } catch {}
  const tiles=starter.map(t=>{const s=stored?.[t.id];return s&&[s.label,s.emoji,s.message].every(v=>typeof v==='string')?{...t,label:s.label,emoji:s.emoji,message:s.message}:t});
  const messageFor = t => [t.emoji.trim(),t.message.trim()].filter(Boolean).join(' ');
  const valid = (label,text) => label.trim() && text.trim() && !text.includes('\0') && [...text].length<=144 && text.split('\n').length<=9;
  let editing=false, edited=null, active=null, timer=0, pending=false, lastManual=0, reply=null;
  const target = () => [E('host').value.trim(), Number(E('port').value)];
  const sameTarget = (a,b) => a[0]===b[0]&&a[1]===b[1];
  function render() {
    E('qb-replies').replaceChildren(); E('qb-moods').replaceChildren(); E('qb-extra').replaceChildren();
    for(const tile of tiles){
      const b=document.createElement('button');b.type='button';
      if(tile.emoji){const emoji=document.createElement('span');emoji.className='qb-emoji';emoji.textContent=tile.emoji;emoji.setAttribute('aria-hidden','true');b.append(emoji)}
      b.append(document.createTextNode(tile.label));
      b.setAttribute('aria-label',(editing?'Edit ':tile.mood?'Set mood status: ':'Send reply: ')+tile.label);
      if(tile.mood&&!editing)b.setAttribute('aria-pressed',String(active?.id===tile.id));
      b.onclick=()=>editing?edit(tile):tile.mood?start(tile):sendReply(tile);
      E(tile.mood?(tiles.indexOf(tile)>=11?'qb-extra':'qb-moods'):'qb-replies').append(b);
    }
    E('qb-edit').textContent=editing?'Done editing':'Edit tiles';E('qb-edit').setAttribute('aria-pressed',String(editing));
    E('qb-stop').disabled=!active;
    E('qb-active').textContent=active?'Mood status on: '+messageFor(tiles.find(t=>t.id===active.id)):'Mood status is off.';
  }
  async function sendReply(tile) { await send(messageFor(tile),E('qb-feedback')); }
  const oneLine = s => s.trim().replace(/\s+/g,' ');
  function clip(chars,budget){return chars.length<=budget?chars.join(''):chars.slice(0,budget-1).join('')+'…'}
  function combine(mood,text){
    const a=[...oneLine(mood)],b=[...oneLine(text)];
    const n=Math.min(a.length, Math.max(96, 143-b.length));
    return clip(a,n)+'\n'+clip(b,143-n);
  }
  const activeText = () => messageFor(tiles.find(t=>t.id===active.id));
  window.velaMoodReply = {
    prepare(text){
      if(!active||!sameTarget(active.target,target())||typeof text!=='string'||!text.trim()||text.includes('\0')||[...text].length>144)return null;
      lastManual=Date.now();
      return {id:active.id,host:active.target[0],port:active.target[1],text,payload:combine(activeText(),text)};
    },
    sent(context){
      if(active?.id===context.id&&sameTarget(active.target,[context.host,context.port]))reply={text:context.text,until:Date.now()+8500};
    }
  };
  async function refresh(force=false) {
    if(!active||pending||(!force&&Date.now()-lastManual<1500))return;
    if(!sameTarget(active.target,target())){stop('Connection changed. Choose a mood to share it again.');return}
    const id=active.id;const text=reply&&reply.until>Date.now()?combine(activeText(),reply.text):activeText();
    pending=true;
    try{
      const [host,port]=active.target;
      await window.crystal.send(host,port,text);
      if(force&&active?.id===id) E('qb-feedback').textContent='Sent to network. Check your VRChat Chatbox.';
    }catch(e){if(active?.id===id){if(/please wait/i.test(e.message)){if(force)E('qb-feedback').textContent='Mood will update shortly.'}else stop(e.message)}}
    finally{pending=false}
  }
  function start(tile) {
    const next=target();
    if(!next[0]||!Number.isInteger(next[1])||next[1]<1||next[1]>65535){E('qb-feedback').textContent='Enter a VRChat IP and port first.';return}
    active={id:tile.id,target:next};reply=null;
    if(!timer)timer=setInterval(refresh,3000);
    render();void refresh(true);
    const extra=tiles.indexOf(tile)>=11;const row=E(extra?'qb-extra':'qb-moods');const b=[...row.children][tiles.filter(t=>t.mood&&(tiles.indexOf(t)>=11)===extra).findIndex(t=>t.id===tile.id)];b?.focus();
  }
  function stop(note='Mood refresh stopped. The last Chatbox message will expire.'){
    clearInterval(timer);timer=0;active=null;reply=null;E('qb-feedback').textContent=note;render();
  }
  function edit(tile){
    edited=tile.id;E('qb-label').value=tile.label;E('qb-emoji').value=tile.emoji;E('qb-message').value=tile.message;E('qb-limit').textContent='';
    E('qb-editor').showModal();E('qb-label').focus();
  }
  E('qb-edit').onclick=()=>{editing=!editing;render()};
  E('qb-stop').onclick=()=>stop();
  E('qb-cancel').onclick=()=>E('qb-editor').close();
  E('qb-form').onsubmit=e=>{
    e.preventDefault();const tile=tiles.find(t=>t.id===edited);
    const next={label:E('qb-label').value.trim(),emoji:E('qb-emoji').value.trim(),message:E('qb-message').value.trim()};
    if(!tile||!next.message||!valid(next.label,messageFor(next))){E('qb-limit').textContent='Enter a label and message. Emoji plus text can use up to 144 characters and 9 lines.';return}
    try{const data=Object.fromEntries(tiles.map(t=>[t.id,t.id===edited?next:t]));localStorage.setItem(key,JSON.stringify(data))}catch{E('qb-limit').textContent='Could not save this tile.';return}
    if(active?.id===edited)stop('Status stopped while editing. Choose the tile again to share the new text.');
    Object.assign(tile,next);E('qb-editor').close();render();E('qb-feedback').textContent='Tile saved.';
  };
  // Keep one-shot composer messages visible briefly before resuming a mood.
  E('send').addEventListener('click',()=>{lastManual=Date.now()},{capture:true});
  E('phrases').addEventListener('click',()=>{lastManual=Date.now()},{capture:true});
  for(const id of ['host','port'])E(id).addEventListener('input',()=>{if(active)stop('Connection changed. Choose a mood again.')});
  window.addEventListener('pagehide',()=>clearInterval(timer));
  render();
})();
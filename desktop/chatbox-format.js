(function(root){
  'use strict';
  const clean=s=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim():'';
  const units=s=>typeof Intl.Segmenter==='function'?[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(s)].map(x=>x.segment):[...s];
  function clip(text,budget){
    if(text.length<=budget)return text;
    if(budget<1)return '';
    let out='';for(const g of units(text)){if(out.length+g.length>=budget)break;out+=g}
    return out+'…';
  }
  function format({mood,time,status,media,reply}){
    const lines=[];
    function add(label,value,min){value=clean(value);if(value)lines.push({label,value,budget:Math.min(value.length,min)})}
    add("I'm feeling: ",mood,18);add('My time: ',time,12);add('Status: ',status,12);
    if(media&&['Listening to','Watching'].includes(media.label))add(media.label+': ',media.text,10);
    add('',reply,18);
    let left=144-Math.max(0,lines.length-1)-lines.reduce((n,l)=>n+l.label.length+l.budget,0);
    for(const i of [lines.length-1,...lines.keys()]){const l=lines[i];if(!l)continue;const extra=Math.max(0,Math.min(left,l.value.length-l.budget));l.budget+=extra;left-=extra}
    return lines.map(l=>l.label+clip(l.value,l.budget)).join('\n');
  }
  const rotate=(entries,seconds,elapsed)=>entries.length?entries[seconds>0?Math.floor(Math.max(0,elapsed)/1000/seconds)%entries.length:0]:'';
  const api={format,rotate};
  if(typeof module==='object')module.exports=api;else root.velaChatbox=api;
})(globalThis);

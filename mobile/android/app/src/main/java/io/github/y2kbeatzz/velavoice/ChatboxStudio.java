package io.github.y2kbeatzz.velavoice;

import java.util.ArrayList;
import java.util.List;
import java.text.BreakIterator;
import java.util.Locale;

final class ChatboxStudio {
 static String clean(String text){return text==null?"":text.replaceAll("[\\p{Cc}\\s]+"," ").trim();}
 static String clip(String text,int room){
  if(text.length()<=room)return text;
  if(room<1)return "";
  BreakIterator boundaries=BreakIterator.getCharacterInstance(Locale.ROOT);
  boundaries.setText(text);
  int stop=boundaries.preceding(room);
  return text.substring(0,Math.max(0,stop))+"…";
 }
 static String[] entries(String source){
  List<String> result=new ArrayList<>();
  for(String line:source.split("\\r?\\n")){String s=clean(line);if(!s.isEmpty())result.add(clip(s,120));if(result.size()==12)break;}
  return result.toArray(new String[0]);
 }
 static String current(String[] lines,int seconds,long elapsed){
  return lines.length==0?"":lines[seconds>0?(int)((Math.max(0,elapsed)/1000/seconds)%lines.length):0];
 }
 static String format(String mood,String clock,String status,DiscordMediaFeed.Media media,String reply){
  String[] labels={"I'm feeling: ","My time: ","Status: ",media==null?"":media.label,""};
  String[] lines={clean(mood),clean(clock),clean(status),media==null?"":clean(media.title),clean(reply)};
  int[] mins={18,12,12,10,18},budgets=new int[5];
  int used=0,count=0;
  for(int i=0;i<5;i++)if(!lines[i].isEmpty()){count++;budgets[i]=Math.min(mins[i],lines[i].length());used+=labels[i].length()+budgets[i];}
  int remaining=144-used-Math.max(0,count-1);
  for(int i:new int[]{4,0,1,2,3}){
   int take=Math.max(0,Math.min(remaining,lines[i].length()-budgets[i]));budgets[i]+=take;remaining-=take;
  }
  StringBuilder out=new StringBuilder();
  for(int i=0;i<5;i++)if(!lines[i].isEmpty()){if(out.length()>0)out.append('\n');out.append(labels[i]).append(clip(lines[i],budgets[i]));}
  return out.toString();
 }
}

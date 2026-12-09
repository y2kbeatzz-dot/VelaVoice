package io.github.y2kbeatzz.velavoice;

import android.os.Handler;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/** Opt-in access to one Discord profile's media presence. No messages or other profiles. */
final class DiscordMediaFeed {
 static String token="",user="",guild="";
 static final DiscordMediaFeed INSTANCE=new DiscordMediaFeed();
 static boolean configure(String bot,String owner,String server){
  if(bot.isEmpty()||!owner.matches("[0-9]{17,20}")||!server.matches("[0-9]{17,20}"))return false;
  INSTANCE.stop();token=bot;user=owner;guild=server;return true;
 }
 static void forget(){INSTANCE.stop();token="";user="";guild="";}
 static boolean configured(){return !token.isEmpty();}
 static final class Media {
  final String label,title;
  Media(String label,String title){this.label=label;this.title=title;}
 }
 static Media pick(JSONArray list){
  if(list==null)return null;
  for(int i=0;i<list.length();i++){
   JSONObject a=list.optJSONObject(i);if(a==null)continue;
   int type=a.optInt("type",-1);String name=ChatboxStudio.clean(a.optString("name",""));
   if((type!=2&&type!=3)||"VRChat".equalsIgnoreCase(name))continue;
   String title=ChatboxStudio.clean(a.optString("details",""));
   if(title.isEmpty())title=ChatboxStudio.clean(a.optString("state",""));
   if(title.isEmpty())title=name;
   if(!title.isEmpty())return new Media(type==2?"Listening to: ":"Watching: ",title);
  }
  return null;
 }
 private final Handler clock=new Handler(Looper.getMainLooper());
 private final OkHttpClient client=new OkHttpClient.Builder().connectTimeout(10,TimeUnit.SECONDS).readTimeout(0,TimeUnit.SECONDS).build();
 volatile Media media;
 private WebSocket connection;
 private boolean running,acked;
 private int delay;
 private Integer seq;
 private final Runnable beat=new Runnable(){@Override public void run(){
  if(!running||connection==null)return;
  if(!acked){connection.cancel();return;}
  acked=false;send(connection,1,seq);clock.postDelayed(this,delay);
 }};
 void start(){if(!running&&configured()){running=true;connect();}}
 void stop(){
  running=false;media=null;clock.removeCallbacksAndMessages(null);
  WebSocket old=connection;connection=null;if(old!=null)old.close(1000,"Stopped");
 }
 private void reconnect(WebSocket ws,int code){
  if(ws!=connection)return;
  connection=null;media=null;clock.removeCallbacks(beat);
  if(code==4004||code==4010||code==4011||code==4012||code==4013||code==4014){running=false;return;}
  if(running)clock.postDelayed(this::connect,12000);
 }
 private void connect(){
  if(!running||connection!=null)return;
  seq=null;acked=true;
  connection=client.newWebSocket(new Request.Builder().url("wss://gateway.discord.gg/?v=10&encoding=json").build(),new WebSocketListener(){
   @Override public void onMessage(WebSocket ws,String message){clock.post(()->receive(ws,message));}
   @Override public void onClosing(WebSocket ws,int code,String reason){clock.post(()->{ws.close(1000,null);reconnect(ws,code);});}
   @Override public void onFailure(WebSocket ws,Throwable t,Response response){clock.post(()->reconnect(ws,0));}
   @Override public void onClosed(WebSocket ws,int code,String reason){clock.post(()->reconnect(ws,code));}
  });
 }
 private static void send(WebSocket ws,int op,Object data){
  try{ws.send(new JSONObject().put("op",op).put("d",data==null?JSONObject.NULL:data).toString());}catch(org.json.JSONException ignored){}
 }
 private void receive(WebSocket ws,String raw){
  if(ws!=connection||!running)return;
  try{
   JSONObject in=new JSONObject(raw);if(!in.isNull("s"))seq=in.getInt("s");
   JSONObject d=in.optJSONObject("d");
   switch(in.optInt("op",-1)){
    case 10:
     delay=d==null?0:d.optInt("heartbeat_interval",0);
     if(delay<1000){ws.cancel();return;}
     send(ws,2,new JSONObject().put("token",token).put("intents",257).put("properties",new JSONObject().put("os","android").put("browser","VelaVoice").put("device","VelaVoice")));
     clock.removeCallbacks(beat);clock.postDelayed(beat,(long)(Math.random()*delay));return;
    case 1:send(ws,1,seq);return;
    case 11:acked=true;return;
    case 7:case 9:ws.close(1000,"Reconnect");return;
    case 0:break;
    default:return;
   }
   if(d==null)return;
   switch(in.optString("t")){
    case "PRESENCE_UPDATE":
     if(guild.equals(d.optString("guild_id"))&&ours(d))accept(d);break;
    case "GUILD_CREATE":
     if(guild.equals(d.optString("id"))){
      media=null;JSONArray entries=d.optJSONArray("presences");if(entries!=null)for(int j=0;j<entries.length();j++){JSONObject p=entries.optJSONObject(j);if(p!=null&&ours(p)){accept(p);break;}}
     }break;
    case "GUILD_DELETE":if(guild.equals(d.optString("id")))media=null;break;
    default:break;
   }
  }catch(org.json.JSONException ignored){}
 }
 private static boolean ours(JSONObject p){JSONObject u=p.optJSONObject("user");return u!=null&&user.equals(u.optString("id"));}
 private void accept(JSONObject p){media="offline".equals(p.optString("status"))?null:pick(p.optJSONArray("activities"));}
}

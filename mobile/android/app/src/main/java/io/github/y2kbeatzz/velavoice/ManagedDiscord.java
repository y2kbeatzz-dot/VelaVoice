package io.github.y2kbeatzz.velavoice;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.security.KeyStore;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import okhttp3.*;

final class ManagedDiscord {
 static final ManagedDiscord INSTANCE=new ManagedDiscord();
 private static final MediaType JSON=MediaType.get("application/json");
 private static final String ALIAS="vela_discord_device";
 private final Handler events=new Handler(Looper.getMainLooper());
 private final OkHttpClient http=new OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).callTimeout(8,TimeUnit.SECONDS).build();
 private SharedPreferences prefs;
 private boolean started,sharing;
 private int shareGeneration,linkGeneration;
 private String device;
 volatile DiscordMediaFeed.Media media;
 private static final java.util.regex.Pattern TIMED=java.util.regex.Pattern.compile("^\\d+(?::\\d{2}){1,2}/\\d+(?::\\d{2}){1,2} · .+");
 private String mediaIdentity="";
 private long firstSeen;
 private String mediaNote="Waiting for Discord media.";
 String mediaStatus(){
  if(!sharing)return "Media sharing is off.";
  if(!started)return "Start your VRChat chatbox status to fetch media.";
  return mediaNote;
 }
 private void forgetMedia(){media=null;mediaIdentity="";firstSeen=0;mediaNote="Waiting for Discord media.";}
 private void seeMedia(String label,String title){
  long now=android.os.SystemClock.elapsedRealtime();
  String name=label+"\n"+title.replaceFirst("^\\d+(?::\\d{2}){1,2}/\\d+(?::\\d{2}){1,2} · ","");
  if(!name.equals(mediaIdentity)){mediaIdentity=name;firstSeen=now;}
  media=new DiscordMediaFeed.Media(label+": ",ChatboxStudio.clip(title,180));
  mediaNote=TIMED.matcher(title).matches()?"Playing media found. Discord supplied playback time.":"Media found. Discord didn’t supply playback time; Seen is time detected by VelaVoice.";
 }
 DiscordMediaFeed.Media mediaForChatbox(){
  DiscordMediaFeed.Media item=media;
  if(item==null||TIMED.matcher(item.title).matches())return item;
  long secs=Math.max(0,(android.os.SystemClock.elapsedRealtime()-firstSeen)/1000);
  String elapsed=String.format(java.util.Locale.ROOT,"%d:%02d",secs/60,secs%60);
  return new DiscordMediaFeed.Media(item.label,"Seen "+elapsed+" · "+item.title);
 }
 interface LinkView { void open(String url); void result(String status); }
 private final Runnable refresh=()->fetchMedia();
 void init(Context context){
  if(prefs!=null)return;
  prefs=context.getApplicationContext().getSharedPreferences("managedDiscord",Context.MODE_PRIVATE);
  device=read();
  sharing=device!=null&&prefs.getBoolean("sharing",false);
 }
 private HttpUrl origin(){
  HttpUrl h=HttpUrl.parse(BuildConfig.DISCORD_RELAY_ORIGIN);
  return h!=null&&h.isHttps()&&h.encodedPath().equals("/")&&h.query()==null&&h.fragment()==null&&h.username().isEmpty()&&h.password().isEmpty()?h:null;
 }
 boolean available(){return origin()!=null;}
 boolean linked(){return device!=null;}
 boolean sharing(){return sharing;}
 private SecretKey secret() throws Exception{
  KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
  SecretKey existing=(SecretKey)ks.getKey(ALIAS,null);
  if(existing!=null)return existing;
  KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
  g.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
   .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
  return g.generateKey();
 }
 private String read(){
  String iv=prefs.getString("iv",""),blob=prefs.getString("encrypted","");if(iv.isEmpty()||blob.isEmpty())return null;
  try{
   Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
   c.init(Cipher.DECRYPT_MODE,secret(),new GCMParameterSpec(128,Base64.decode(iv,Base64.NO_WRAP)));
   String value=new String(c.doFinal(Base64.decode(blob,Base64.NO_WRAP)),StandardCharsets.UTF_8);
   return value.matches("[A-Za-z0-9_-]{43}")?value:null;
  }catch(Exception e){return null;}
 }
 private boolean save(String key){
  if(!key.matches("[A-Za-z0-9_-]{43}"))return false;
  try{
   Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,secret());
   prefs.edit().putString("iv",Base64.encodeToString(c.getIV(),Base64.NO_WRAP))
    .putString("encrypted",Base64.encodeToString(c.doFinal(key.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP))
    .putBoolean("sharing",false).apply();
   device=key;sharing=false;return true;
  }catch(Exception e){return false;}
 }
 interface Result {void done(int code,JSONObject json);}
 private void request(String path,String method,String key,Result result){
  HttpUrl base=origin();if(base==null){result.done(0,null);return;}
  Request.Builder b=new Request.Builder().url(base.resolve(path)).header("Accept","application/json");
  if(key!=null)b.header("Authorization","Bearer "+key);
  b.method(method,"POST".equals(method)?RequestBody.create("{}",JSON):null);
  http.newCall(b.build()).enqueue(new Callback(){
   @Override public void onFailure(Call call,java.io.IOException e){events.post(()->result.done(0,null));}
   @Override public void onResponse(Call call,Response response){
    try(Response r=response){
     int code=r.code();JSONObject parsed=null;
     try{if(r.body()!=null&&r.body().contentLength()<=8192)parsed=new JSONObject(r.peekBody(8193).string());}catch(Exception ignored){}
     JSONObject snapshot=parsed;events.post(()->result.done(code,snapshot));
    }
   }
  });
 }
 void begin(LinkView view){
  int gen=++linkGeneration;
  request("/v1/link/start","POST",null,(code,data)->{
   if(gen!=linkGeneration)return;
   if(code!=201||data==null){view.result("The VelaVoice Discord service isn’t available.");return;}
   String url=data.optString("authorization"),poll=data.optString("pollKey");
   HttpUrl browser=HttpUrl.parse(url);
   if(browser==null||!browser.isHttps()||!browser.host().equals("discord.com")||!browser.encodedPath().equals("/oauth2/authorize")||!poll.matches("[A-Za-z0-9_-]{43}")){view.result("The authorization link was invalid.");return;}
   view.open(url);
   poll(gen,poll,android.os.SystemClock.elapsedRealtime()+300000,view);
  });
 }
 void cancelLink(){linkGeneration++;}
 private void poll(int gen,String key,long expires,LinkView view){
  if(gen!=linkGeneration)return;
  if(android.os.SystemClock.elapsedRealtime()>=expires){view.result("The link expired. Start Connect Discord again.");return;}
  request("/v1/link/finish","POST",key,(status,data)->{
   if(gen!=linkGeneration)return;
   if(status==202||status==0){events.postDelayed(()->poll(gen,key,expires,view),3000);return;}
   if(status==200&&data!=null&&save(data.optString("deviceKey"))){view.result("Discord linked. Turn on Share Discord media when you’re ready.");return;}
   String reason=data==null?"":data.optString("error");
   view.result(reason.equals("join_required")?"Join the VelaVoice Discord server first, then try again.":"Couldn’t link Discord. Try again.");
  });
 }
 void setSharing(boolean value){sharing=linked()&&value;prefs.edit().putBoolean("sharing",sharing).apply();restart();}
 void unlink(Result result){
  cancelLink();
  if(device==null){result.done(200,null);return;}
  setSharing(false);
  request("/v1/device","DELETE",device,(status,json)->{
   if(status==200||status==401)clear();
   result.done(status,json);
  });
 }
 private void clear(){device=null;sharing=false;prefs.edit().clear().apply();restart();}
 void start(){started=true;restart();}
 void stop(){started=false;restart();}
 private void restart(){shareGeneration++;events.removeCallbacks(refresh);forgetMedia();if(started&&sharing&&device!=null)events.post(refresh);}
 private void fetchMedia(){
  if(!started||!sharing||device==null)return;
  int gen=shareGeneration;
  request("/v1/media","GET",device,(status,data)->{
   if(gen!=shareGeneration)return;
   if(status==401){clear();return;}
   JSONObject picked=data==null?null:data.optJSONObject("media");
   String label=picked==null?"":picked.optString("label"),text=picked==null?"":ChatboxStudio.clean(picked.optString("text"));
   if(status==200&&!text.isEmpty()&&(label.equals("Watching")||label.equals("Listening to")))seeMedia(label,text);
   else{forgetMedia();mediaNote=status==200?"No Listening or Watching activity received from Discord yet.":"The Discord relay hasn’t answered yet. VelaVoice will retry.";}
   events.postDelayed(refresh,4000);
  });
 }
}

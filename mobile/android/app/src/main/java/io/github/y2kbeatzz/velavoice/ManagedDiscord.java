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
 private HttpUrl localOrigin;
 private OkHttpClient localHttp;
 private boolean started,sharing;
 private int shareGeneration,linkGeneration;
 private String device;
 volatile DiscordMediaFeed.Media media;
 interface LinkView { void open(String url); void result(String status); }
 private final Runnable refresh=()->fetchMedia();
 void init(Context context){
  if(prefs!=null)return;
  prefs=context.getApplicationContext().getSharedPreferences("managedDiscord",Context.MODE_PRIVATE);
  device=read();
  String savedOrigin=prefs.getString("localOrigin",""),savedPin=prefs.getString("localPin","");
  if(!savedOrigin.isEmpty())try{localOrigin=localUrl(savedOrigin);localHttp=pinned(savedPin,localOrigin.host());}catch(Exception e){localOrigin=null;localHttp=null;device=null;}
  sharing=device!=null&&prefs.getBoolean("sharing",false);
 }
 private HttpUrl origin(){
  if(localOrigin!=null)return localOrigin;
  HttpUrl h=HttpUrl.parse(BuildConfig.DISCORD_RELAY_ORIGIN);
  return h!=null&&h.isHttps()&&h.encodedPath().equals("/")&&h.query()==null&&h.fragment()==null&&h.username().isEmpty()&&h.password().isEmpty()?h:null;
 }
 private static HttpUrl localUrl(String value){
  HttpUrl u=HttpUrl.parse(value);
  if(u==null||!u.isHttps()||u.port()!=47281||!u.encodedPath().equals("/")||u.query()!=null||u.fragment()!=null||!u.username().isEmpty()||!u.password().isEmpty()||
    !u.host().matches("(10|192\\.168|172\\.(1[6-9]|2[0-9]|3[01]))(?:\\.\\d{1,3}){2,3}"))throw new IllegalArgumentException("Invalid local Vela Link address.");
  return u;
 }
 private OkHttpClient pinned(String pin,String expectedHost) throws Exception {
  if(!pin.matches("[a-f0-9]{64}"))throw new IllegalArgumentException("Invalid certificate fingerprint.");
  javax.net.ssl.X509TrustManager cert=new javax.net.ssl.X509TrustManager(){
   public java.security.cert.X509Certificate[] getAcceptedIssuers(){return new java.security.cert.X509Certificate[0];}
   public void checkClientTrusted(java.security.cert.X509Certificate[] c,String a) throws java.security.cert.CertificateException{throw new java.security.cert.CertificateException();}
   public void checkServerTrusted(java.security.cert.X509Certificate[] chain,String a) throws java.security.cert.CertificateException{
    try{
     if(chain==null||chain.length!=1)throw new java.security.cert.CertificateException();
     chain[0].checkValidity();byte[] b=java.security.MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
     StringBuilder h=new StringBuilder();for(byte x:b)h.append(String.format(java.util.Locale.ROOT,"%02x",x&255));
     if(!java.security.MessageDigest.isEqual(h.toString().getBytes(StandardCharsets.UTF_8),pin.getBytes(StandardCharsets.UTF_8)))throw new java.security.cert.CertificateException();
    }catch(Exception e){throw new java.security.cert.CertificateException("The Mac’s certificate does not match this pairing code.");}
   }
  };
  javax.net.ssl.SSLContext tls=javax.net.ssl.SSLContext.getInstance("TLS");
  tls.init(null,new javax.net.ssl.TrustManager[]{cert},null);
  return http.newBuilder().sslSocketFactory(tls.getSocketFactory(),cert).hostnameVerifier((host,session)->expectedHost.equals(host)).build();
 }
 void pairLocal(String code,Result result){
  if(linked()||!code.startsWith("VELALINK1.")||code.length()>1000){result.done(400,null);return;}
  try{
   JSONObject json=new JSONObject(new String(Base64.decode(code.substring(10),Base64.URL_SAFE|Base64.NO_WRAP),StandardCharsets.UTF_8));
   HttpUrl address=localUrl(json.getString("origin"));
   String pin=json.getString("pin"),pair=json.getString("pair");
   if(!pair.matches("[A-Za-z0-9_-]{43}"))throw new IllegalArgumentException();
   OkHttpClient client=pinned(pin,address.host());
   Request req=new Request.Builder().url(address.resolve("/v1/local/pair")).header("Authorization","Bearer "+pair).post(RequestBody.create("{}",JSON)).build();
   client.newCall(req).enqueue(new Callback(){
    @Override public void onFailure(Call call,java.io.IOException e){events.post(()->result.done(0,null));}
    @Override public void onResponse(Call call,Response response){
     try(Response r=response){
      int status=r.code();
      String key="";
      try{key=new JSONObject(r.peekBody(8193).string()).optString("deviceKey");}catch(Exception ignored){}
      final String found=key;
      events.post(()->{
       if(linked()){result.done(409,null);return;}
       if(status!=200||!save(found)){result.done(status==200?500:status,null);return;}
       localOrigin=address;localHttp=client;prefs.edit().putString("localOrigin",address.toString()).putString("localPin",pin).apply();
       result.done(200,null);
      });
     }
    }
   });
  }catch(Exception e){result.done(400,null);}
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
  (localHttp!=null?localHttp:http).newCall(b.build()).enqueue(new Callback(){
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
  if(localOrigin!=null){view.result("This app is set to use your Mac. Use Pair with Mac to reconnect.");return;}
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
 private void clear(){device=null;sharing=false;localOrigin=null;localHttp=null;prefs.edit().clear().apply();restart();}
 void start(){started=true;restart();}
 void stop(){started=false;restart();}
 private void restart(){shareGeneration++;events.removeCallbacks(refresh);media=null;if(started&&sharing&&device!=null)events.post(refresh);}
 private void fetchMedia(){
  if(!started||!sharing||device==null)return;
  int gen=shareGeneration;
  request("/v1/media","GET",device,(status,data)->{
   if(gen!=shareGeneration)return;
   if(status==401){clear();return;}
   JSONObject picked=data==null?null:data.optJSONObject("media");
   String label=picked==null?"":picked.optString("label"),text=picked==null?"":ChatboxStudio.clean(picked.optString("text"));
   media=status==200&&!text.isEmpty()&&(label.equals("Watching")||label.equals("Listening to"))?new DiscordMediaFeed.Media(label+": ",ChatboxStudio.clip(text,180)):null;
   events.postDelayed(refresh,4000);
  });
 }
}

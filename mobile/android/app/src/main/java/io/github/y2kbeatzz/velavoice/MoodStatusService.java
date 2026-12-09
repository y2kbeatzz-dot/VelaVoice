package io.github.y2kbeatzz.velavoice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A user-started, visible service for the experimental Quest edition only. */
public final class MoodStatusService extends Service {
 static final String START="io.github.y2kbeatzz.velavoice.mood.START";
 static final String REPLY="io.github.y2kbeatzz.velavoice.mood.REPLY";
 static final String STOP="io.github.y2kbeatzz.velavoice.mood.STOP";
 static final String CHANNEL="quick_board_mood";
 static volatile Session active;
 static volatile String failure="";
 static final class Session {
  final String id, text, host;
  final int port,speed;final boolean clock; final long origin; final String[] statuses;
  Session(String id,String text,String host,int port,boolean clock,String[] statuses,int speed){this.id=id;this.text=text;this.host=host;this.port=port;this.clock=clock;this.statuses=statuses;this.speed=speed;this.origin=SystemClock.elapsedRealtime();}
 }
 private final Handler handler=new Handler(Looper.getMainLooper());
 private final ExecutorService network=Executors.newSingleThreadExecutor();
 private long lastSend=0, replyUntil;
 private String reply="";
 private final Runnable tick=this::tick;
 @Override public IBinder onBind(Intent i){return null;}

 static InetAddress ipv4(String host) throws Exception {
  String[] parts=host.split("\\.",-1);
  if(parts.length!=4)throw new IllegalArgumentException("Enter a numeric IPv4 address.");
  byte[] address=new byte[4];
  for(int i=0;i<4;i++){if(!parts[i].matches("[0-9]{1,3}"))throw new IllegalArgumentException("Invalid IPv4 address.");int n=Integer.parseInt(parts[i]);if(n>255)throw new IllegalArgumentException("Invalid IPv4 address.");address[i]=(byte)n;}
  return InetAddress.getByAddress(address);
 }
 static boolean valid(String text){return text!=null&&!text.trim().isEmpty()&&text.codePointCount(0,text.length())<=144&&text.indexOf(0)<0;}
 @Override public int onStartCommand(Intent i,int flags,int startId){
  if(i==null||!BuildConfig.QUEST_EDITION){finish();return START_NOT_STICKY;}
  String action=i.getAction();
  if(STOP.equals(action)){finish();return START_NOT_STICKY;}
  if(START.equals(action)){
   String id=i.getStringExtra("id"),text=i.getStringExtra("text"),host=i.getStringExtra("host");
   int port=i.getIntExtra("port",0);
   try{
    String[] entries=i.getStringArrayExtra("statuses");if(entries==null)entries=new String[0];
    boolean clock=i.getBooleanExtra("clock",true);
    if(id==null||host==null||(!valid(text)&&!("studio".equals(id)&&(clock||entries.length>0)))||port<1||port>65535)throw new IllegalArgumentException("Check the VRChat destination and mood text.");
    ipv4(host);
    Notification n=notification();
    if(Build.VERSION.SDK_INT>=34)startForeground(1841,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
    else startForeground(1841,n);
    active=new Session(id,text,host,port,clock,entries,i.getIntExtra("speed",20));failure="";reply="";replyUntil=0;
    ManagedDiscord.INSTANCE.init(this);ManagedDiscord.INSTANCE.start();schedule(0);
   }catch(Exception e){failure="Quest background status could not start: "+e.getMessage();finish();}
  }else if(REPLY.equals(action)){
   Session s=active;String text=i.getStringExtra("text");
   if(s!=null&&s.id.equals(i.getStringExtra("id"))&&s.host.equals(i.getStringExtra("host"))&&s.port==i.getIntExtra("port",0)&&valid(text)){
    reply=text;replyUntil=SystemClock.elapsedRealtime()+8500;schedule(0);
   }
  }
  return START_NOT_STICKY;
 }
 private Notification notification(){
  NotificationManager mgr=getSystemService(NotificationManager.class);
  mgr.createNotificationChannel(new NotificationChannel(CHANNEL,"VelaVoice mood status",NotificationManager.IMPORTANCE_LOW));
  int opts=PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE;
  PendingIntent open=PendingIntent.getActivity(this,1841,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),opts);
  PendingIntent stop=PendingIntent.getService(this,1842,new Intent(this,MoodStatusService.class).setAction(STOP),opts);
  return new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info)
   .setContentTitle("VelaVoice mood status is on").setContentText("Refreshing your VRChat Chatbox")
   .setContentIntent(open).setVisibility(Notification.VISIBILITY_PRIVATE).setOnlyAlertOnce(true).setOngoing(true)
   .addAction(new Notification.Action.Builder(null,"Stop status",stop).build()).build();
 }
 private void schedule(long ms){handler.removeCallbacks(tick);handler.postDelayed(tick,ms);}
 private void tick(){
  Session s=active;if(s==null)return;
  long now=SystemClock.elapsedRealtime(),wait=1500-(now-lastSend);
  if(wait>0){schedule(wait);return;}
  String clock=s.clock?android.text.format.DateFormat.getTimeFormat(this).format(new java.util.Date()):"";
  String text=ChatboxStudio.format(s.text,clock,ChatboxStudio.current(s.statuses,s.speed,now-s.origin),ManagedDiscord.INSTANCE.mediaForChatbox(),replyUntil>now?reply:"");
  lastSend=now;
  network.execute(()->{
   if(active!=s)return;
   try(DatagramSocket socket=new DatagramSocket()){
    ByteArrayOutputStream out=new ByteArrayOutputStream();
    MainActivity.osc(out,"/chatbox/input");MainActivity.osc(out,",sTF");MainActivity.osc(out,text);
    byte[] bytes=out.toByteArray();
    socket.send(new DatagramPacket(bytes,bytes.length,ipv4(s.host),s.port));
   }catch(Exception e){
    handler.post(()->{if(active==s){failure="Quest status stopped: "+e.getMessage();finish();}});
   }
  });
  schedule(3000);
 }
 private void finish(){ManagedDiscord.INSTANCE.stop();active=null;handler.removeCallbacks(tick);if(Build.VERSION.SDK_INT>=24)stopForeground(STOP_FOREGROUND_REMOVE);else stopForeground(true);stopSelf();}
 @Override public void onDestroy(){ManagedDiscord.INSTANCE.stop();active=null;handler.removeCallbacksAndMessages(null);network.shutdownNow();super.onDestroy();}
}

package io.github.y2kbeatzz.velavoice;
import android.app.Activity;import android.net.nsd.*;import android.os.Handler;import android.os.Looper;import android.graphics.Color;import android.graphics.Typeface;import android.graphics.drawable.GradientDrawable;import android.os.Bundle;import android.content.SharedPreferences;import android.widget.*;import android.view.View;import java.net.*;import java.io.*;import java.nio.charset.StandardCharsets;import java.util.*;
public class MainActivity extends Activity{
 EditText host,port,message; TextView status, networkStatus, targetTitle; boolean questTarget; Button questButton, pcButton; LinearLayout phrases; SharedPreferences prefs; ArrayList<String> items; long last; NsdManager nsd; NsdManager.DiscoveryListener listener; Handler handler=new Handler(Looper.getMainLooper()); LinearLayout devices; Button scan; final ArrayDeque<NsdServiceInfo> queue=new ArrayDeque<>(); final Set<String> seen=new HashSet<>(); boolean resolving; int generation;
 static final class QuickTile {
  final String id; final boolean mood;
  String label,emoji,message;
  QuickTile(String id,String label,String emoji,String message,boolean mood){this.id=id;this.label=label;this.emoji=emoji;this.message=message;this.mood=mood;}
  String payload(){return (emoji.trim().isEmpty()?"":emoji.trim()+" ")+message.trim();}
 }
 final QuickTile[] quickTiles={
  new QuickTile("yes","Yes","✅","Yes.",false),
  new QuickTile("maybe","Maybe","🤔","Maybe.",false),
  new QuickTile("no","No","❌","No.",false),
  new QuickTile("thanks","Thank you","💚","Thank you!",false),
  new QuickTile("unsure","I don’t know","🤷","I don’t know.",false),
  new QuickTile("sorry","I’m sorry","🙏","I’m sorry.",false),
  new QuickTile("great","Great day","😄","I’m having a great day.",true),
  new QuickTile("good","Good day","🙂","I’m having a good day.",true),
  new QuickTile("okay","Doing okay","😐","I’m doing okay.",true),
  new QuickTile("rough","Rough day","😔","I’m having a rough day.",true),
  new QuickTile("space","Need space","🫶","I need a little space right now.",true),
  new QuickTile("listen","Listening","🎧","I’m listening, just not talking.",true),
  new QuickTile("low","Low energy","🪫","I’m low on energy today.",true),
  new QuickTile("overwhelmed","Overstimulated","🫧","I’m overstimulated and need things a little quieter.",true),
  new QuickTile("break","Taking a break","☕","I’m taking a short break.",true),
  new QuickTile("chat","Up for chatting","💬","I’m up for chatting.",true),
  new QuickTile("quiet","Quiet tonight","🌙","I’m around, just quiet tonight.",true),
  new QuickTile("checkin","Check in on me","💛","I could use a little check-in today.",true)
 };
 boolean quickEditing=false,showMoreMoods=false,showQuestClock=true;
 String quickReply="";long quickReplyUntil=0;
 final Set<String> extraMoodIds=new HashSet<>(Arrays.asList("listen","low","overwhelmed","break","chat","quiet","checkin"));
 LinearLayout quickRows,questColumns,questBoardPane,questToolsPane;
 boolean questWide=false;
 int questGridColumns=2;
 TextView quickStatus,quickActive;
 Button quickEdit,quickStop;
 QuickTile activeMood;
 String activeMoodTarget;
 long lastManual=0, studioOrigin=0;
 final QuickTile studioTile=new QuickTile("studio","Custom status","","",true);
 final int[] statusSpeeds={0,10,20,30,60};
 String[] statusEntries(){return ChatboxStudio.entries(prefs.getString("vela.studio.statuses",""));}
 int statusSpeed(){int speed=prefs.getInt("vela.studio.speed",20);for(int v:statusSpeeds)if(speed==v)return speed;return 20;}
 String studioPayload(QuickTile t,String reply){
  String time=showQuestClock?android.text.format.DateFormat.getTimeFormat(this).format(new java.util.Date()):"";
  return ChatboxStudio.format(t.payload(),time,ChatboxStudio.current(statusEntries(),statusSpeed(),android.os.SystemClock.elapsedRealtime()-studioOrigin),ManagedDiscord.INSTANCE.media,reply);
 }
 void openDiscordMedia(){
  ManagedDiscord link=ManagedDiscord.INSTANCE;
  if(!link.available()){pairDiscordMac();return;}
  if(link.linked()){
   new android.app.AlertDialog.Builder(this).setTitle("Discord connected").setMessage("VelaVoice only shares Listening or Watching while Chatbox sharing is running.")
    .setNegativeButton("Close",null).setNeutralButton("Unlink",(d,w)->link.unlink((status,data)->quickStatus.setText(status==200||status==401?"Discord unlinked.":"Media sharing is off. Try Unlink again when connected.")))
    .setPositiveButton(link.sharing()?"Stop media sharing":"Share Discord media",(d,w)->{
     link.setSharing(!link.sharing());quickStatus.setText(link.sharing()?"Discord media sharing is enabled.":"Discord media sharing is off.");
    }).show();return;
  }
  new android.app.AlertDialog.Builder(this).setTitle("Connect Discord")
    .setNeutralButton("Pair with Mac",(d,w)->pairDiscordMac())
    .setMessage("Sign in on Discord to link your account once. After linking, media sharing stays off until you turn it on. No passwords, IDs, or tokens are typed into VelaVoice.")
    .setNegativeButton("Cancel",null).setPositiveButton("Continue",(d,w)->link.begin(new ManagedDiscord.LinkView(){
      @Override public void open(String url){
       try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse(url)));quickStatus.setText("Finish linking on Discord, then return here.");}
       catch(Exception e){link.cancelLink();quickStatus.setText("Couldn’t open Discord in your browser.");}
      }
      @Override public void result(String status){if(!isFinishing())quickStatus.setText(status);}
    })).show();
 }
 void pairDiscordMac(){
  EditText input=new EditText(this);input.setInputType(129);input.setSingleLine(true);input.setHint("Paste Mac pairing code");styleInput(input);
  android.app.AlertDialog dialog=new android.app.AlertDialog.Builder(this).setTitle("Pair Vela Link on Mac")
   .setMessage("Open Vela Link on your Mac and paste the one-time code here. Both devices need the same private Wi-Fi.").setView(input)
   .setNegativeButton("Cancel",null).setPositiveButton("Pair",null).create();
  dialog.setOnShowListener(d->dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
   String code=input.getText().toString().trim();
   dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setEnabled(false);
   ManagedDiscord.INSTANCE.pairLocal(code,(status,result)->{
    if(status==200){dialog.dismiss();quickStatus.setText("Mac linked. Open Connect Discord to turn on media sharing.");}
    else {dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setEnabled(true);input.setError("Check your Wi-Fi, the Mac relay and the current code.");}
   });
  }));dialog.show();
 }
 void openStudio(){
  ScrollView scroll=new ScrollView(this);LinearLayout form=new LinearLayout(this);form.setOrientation(1);form.setPadding(dp(16),dp(12),dp(16),dp(12));scroll.addView(form);
  form.addView(quickText("Type one custom status per line, up to 12.",false));
  EditText field=new EditText(this);field.setHint("Mic off\nCome say hi");field.setMinLines(3);field.setGravity(android.view.Gravity.TOP);field.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(1451)});field.setText(prefs.getString("vela.studio.statuses",""));styleInput(field);form.addView(field);
  form.addView(quickText("Rotation interval",false));
  Spinner spinner=new Spinner(this);ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Pin first status","10 seconds","20 seconds","30 seconds","60 seconds"});spinner.setAdapter(adapter);
  for(int j=0;j<statusSpeeds.length;j++)if(statusSpeeds[j]==statusSpeed())spinner.setSelection(j);
  form.addView(spinner);
  CheckBox clock=new CheckBox(this);clock.setText("Show My time");clock.setTextColor(ink());clock.setChecked(showQuestClock);form.addView(clock);
  new android.app.AlertDialog.Builder(this).setTitle("Chatbox Studio").setView(scroll).setNegativeButton("Cancel",null)
   .setPositiveButton("Save",(dlg,which)->{
    String raw=field.getText().toString();showQuestClock=clock.isChecked();
    prefs.edit().putString("vela.studio.statuses",String.join("\n",ChatboxStudio.entries(raw))).putInt("vela.studio.speed",statusSpeeds[spinner.getSelectedItemPosition()]).putBoolean("vela.questClock",showQuestClock).apply();
    if(activeMood==studioTile&&!showQuestClock&&statusEntries().length==0)stopMood("Add a custom status or turn on the clock to share.");
    else if(activeMood!=null)startMood(activeMood);
    else quickStatus.setText("Chatbox Studio settings saved.");
   }).show();
 }
 final Runnable moodTimer=new Runnable(){public void run(){
  if(activeMood==null)return;
  if(!moodTarget().equals(activeMoodTarget)){stopMood("Connection changed. Choose a mood again.");return;}
  long now=android.os.SystemClock.elapsedRealtime();
  if(now-lastManual>=1500)sendInternal(studioPayload(activeMood,quickReplyUntil>now?quickReply:""),quickStatus,true,false);
  handler.postDelayed(this,3000);
 }};
 String moodTarget(){return host.getText().toString().trim()+":"+port.getText().toString();}
 boolean validQuick(String label,String emoji,String message){
  String p=(emoji.trim().isEmpty()?"":emoji.trim()+" ")+message.trim();
  return !label.trim().isEmpty() && label.codePointCount(0,label.length())<=40 && emoji.codePointCount(0,emoji.length())<=24 && !message.trim().isEmpty() && p.codePointCount(0,p.length())<=144 && p.split("\n",-1).length<=9 && p.indexOf(0)<0;
 }
 void readQuick(){
  try{
   org.json.JSONObject json=new org.json.JSONObject(prefs.getString("vela.quickBoard.v1","{}"));
   for(QuickTile t:quickTiles){
    org.json.JSONObject o=json.optJSONObject(t.id);if(o==null)continue;
    String label=o.optString("label",t.label),emoji=o.optString("emoji",t.emoji),message=o.optString("message",t.message);
    if(validQuick(label,emoji,message)){t.label=label;t.emoji=emoji;t.message=message;}
   }
  }catch(org.json.JSONException ignored){}
 }
 TextView quickText(String title,boolean bold){
  TextView n=new TextView(this);n.setText(title);n.setTextColor(ink());n.setTextSize(bold?17:14);
  if(bold)n.setTypeface(null,Typeface.BOLD);return n;
 }
 void addQuickBoard(LinearLayout root){
  readQuick();
  LinearLayout card=new LinearLayout(this);card.setOrientation(1);card.setPadding(dp(12),dp(12),dp(12),dp(12));card.setBackground(shape(surface(),18));
  card.addView(quickText("Quick Board",true));
  showQuestClock=prefs.getBoolean("vela.questClock",true);
  Button studio=new Button(this);studio.setText("Chatbox Studio");style(studio,false);studio.setOnClickListener(v->openStudio());card.addView(studio);
  Button media=new Button(this);media.setText("Connect Discord");style(media,false);media.setOnClickListener(v->openDiscordMedia());card.addView(media);
  quickEdit=new Button(this);style(quickEdit,false);quickEdit.setMinHeight(dp(44));quickEdit.setOnClickListener(v->{quickEditing=!quickEditing;renderQuick();});card.addView(quickEdit);
  Button startStudio=new Button(this);startStudio.setText("Start custom status");style(startStudio,false);startStudio.setOnClickListener(v->{if(showQuestClock||statusEntries().length>0)startMood(studioTile);else quickStatus.setText("Add a custom status or turn on My time first.");});card.addView(startStudio);
  quickRows=new LinearLayout(this);quickRows.setOrientation(1);card.addView(quickRows);
  quickStop=new Button(this);quickStop.setText("Stop chatbox sharing");style(quickStop,false);quickStop.setMinHeight(dp(44));quickStop.setOnClickListener(v->stopMood("Mood refresh stopped. The last message will expire."));card.addView(quickStop);
  quickActive=quickText("",false);quickStatus=quickText("",false);quickStatus.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
  card.addView(quickActive);card.addView(quickStatus);card.addView(quickText(BuildConfig.QUEST_EDITION?"Replies appear below your mood. A background service can keep it visible in VRChat.":"Replies appear below your mood while VelaVoice is in front.",false));
  root.addView(card);renderQuick();
 }
 void renderQuick(){
  if(quickRows==null)return;
  quickRows.removeAllViews();quickEdit.setText(quickEditing?"Done editing":"Edit tiles");
  for(boolean mood:new boolean[]{false,true}){
   quickRows.addView(quickText(mood?"How I’m doing":"Quick replies",true));
   int columns=BuildConfig.QUEST_EDITION?questGridColumns:(getResources().getConfiguration().screenWidthDp>=340?3:2);
   int i=0;LinearLayout row=null;
   for(QuickTile t:quickTiles){
    if(t.mood!=mood||(!showMoreMoods&&extraMoodIds.contains(t.id)))continue;
    if(i%columns==0){row=new LinearLayout(this);row.setOrientation(0);quickRows.addView(row,new LinearLayout.LayoutParams(-1,-2));}
    Button b=new Button(this);style(b,false);b.setTextSize(BuildConfig.QUEST_EDITION?16:14);b.setMinHeight(dp(BuildConfig.QUEST_EDITION?62:48));b.setPadding(dp(4),dp(5),dp(4),dp(5));b.setText((t.emoji.isEmpty()?"":t.emoji+"\n")+t.label);
    b.setContentDescription((quickEditing?"Edit ":mood?"Set mood status: ":"Send reply: ")+t.label+(activeMood==t?", selected":""));
    if(activeMood==t)b.setBackground(shape(dark?0xff275443:0xffc7eddb,12));
    LinearLayout.LayoutParams tile=new LinearLayout.LayoutParams(0,-2,1);tile.setMargins(dp(3),dp(4),dp(3),dp(4));row.addView(b,tile);
    b.setOnClickListener(v->{if(quickEditing)editQuick(t);else if(t.mood)startMood(t);else sendInternal(t.payload(),quickStatus,false,true);});
    i++;
   }
  }
  Button more=new Button(this);style(more,false);more.setMinHeight(dp(44));more.setText(showMoreMoods?"Fewer statuses":"More statuses");more.setOnClickListener(v->{showMoreMoods=!showMoreMoods;renderQuick();});quickRows.addView(more);
  quickStop.setEnabled(activeMood!=null);quickActive.setText(activeMood==null?"Mood status is off.":(activeMood==studioTile?"Custom status is on.":"Mood status on: "+activeMood.payload()));
 }
 void editQuick(QuickTile t){
  ScrollView sc=new ScrollView(this);LinearLayout form=new LinearLayout(this);form.setOrientation(1);form.setPadding(dp(16),dp(8),dp(16),dp(8));sc.addView(form);
  EditText label=new EditText(this),emoji=new EditText(this),message=new EditText(this);
  String[] hints={"Button label","Emoji (optional)","Chatbox message"};String[] data={t.label,t.emoji,t.message};
  EditText[] fields={label,emoji,message};
  for(int i=0;i<fields.length;i++){form.addView(quickText(hints[i],false));fields[i].setHint(hints[i]);fields[i].setText(data[i]);styleInput(fields[i]);form.addView(fields[i]);}
  label.setSingleLine(true);emoji.setSingleLine(true);message.setMinLines(2);
  TextView problem=quickText("",false);form.addView(problem);
  android.app.AlertDialog dlg=new android.app.AlertDialog.Builder(this).setTitle("Edit tile").setView(sc).setNegativeButton("Cancel",null).setPositiveButton("Save",null).create();
  dlg.setOnShowListener(d->dlg.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
   String l=label.getText().toString().trim(),e=emoji.getText().toString().trim(),m=message.getText().toString().trim();
   if(!validQuick(l,e,m)){problem.setText("Enter a label and message. Emoji plus text can use up to 144 characters and 9 lines.");return;}
   try{
    org.json.JSONObject all=new org.json.JSONObject();
    for(QuickTile q:quickTiles){org.json.JSONObject value=new org.json.JSONObject();value.put("label",q==t?l:q.label);value.put("emoji",q==t?e:q.emoji);value.put("message",q==t?m:q.message);all.put(q.id,value);}
    prefs.edit().putString("vela.quickBoard.v1",all.toString()).apply();
   }catch(org.json.JSONException err){problem.setText("Could not save this tile.");return;}
   if(activeMood==t)stopMood("Status stopped while editing. Choose the tile again to share it.");
   t.label=l;t.emoji=e;t.message=m;dlg.dismiss();renderQuick();quickStatus.setText("Tile saved.");
  }));dlg.show();
 }
 void startMood(QuickTile t){
  String h=host.getText().toString().trim();int p;
  try{p=Integer.parseInt(port.getText().toString());}catch(NumberFormatException e){p=0;}
  if(h.isEmpty()||p<1||p>65535){quickStatus.setText("Enter a VRChat IP and port first.");return;}
  handler.removeCallbacks(moodTimer);activeMood=t;studioOrigin=android.os.SystemClock.elapsedRealtime();activeMoodTarget=moodTarget();quickReply="";quickReplyUntil=0;renderQuick();
  if(BuildConfig.QUEST_EDITION){
   try{
    MoodStatusService.ipv4(h);
    prefs.edit().putString("host",h).putString(questTarget?"questHost":"pcHost",h).putString("port",Integer.toString(p)).apply();
    MoodStatusService.failure="";
    android.content.Intent i=new android.content.Intent(this,MoodStatusService.class).setAction(MoodStatusService.START);
    i.putExtra("id",t.id).putExtra("text",t.payload()).putExtra("host",h).putExtra("port",p).putExtra("clock",showQuestClock).putExtra("statuses",statusEntries()).putExtra("speed",statusSpeed());
    startForegroundService(i);quickStatus.setText("Starting Quest background status…");
    handler.postDelayed(()->syncQuestMood(true),650);
   }catch(Exception e){stopMood("Could not start Quest status: "+e.getMessage());}
  }else{ManagedDiscord.INSTANCE.start();sendInternal(studioPayload(t,""),quickStatus,true,true);handler.postDelayed(moodTimer,3000);}
 }
 void stopMood(String msg){
  handler.removeCallbacks(moodTimer);activeMood=null;activeMoodTarget=null;quickReply="";quickReplyUntil=0;
  ManagedDiscord.INSTANCE.stop();
  if(BuildConfig.QUEST_EDITION)stopService(new android.content.Intent(this,MoodStatusService.class));
  if(quickStatus!=null)quickStatus.setText(msg);renderQuick();
 }
 void syncQuestMood(boolean report){
  if(!BuildConfig.QUEST_EDITION||quickRows==null)return;
  MoodStatusService.Session s=MoodStatusService.active;
  activeMood=null;activeMoodTarget=null;
  if(s!=null){
   if(studioTile.id.equals(s.id)){activeMood=studioTile;activeMoodTarget=s.host+":"+s.port;}
   else for(QuickTile t:quickTiles)if(t.id.equals(s.id)){activeMood=t;activeMoodTarget=s.host+":"+s.port;break;}
  }
  if(!MoodStatusService.failure.isEmpty())quickStatus.setText(MoodStatusService.failure);
  else if(report)quickStatus.setText(activeMood==null?"Quest background status is off.":"Quest background status is on. Switch to VRChat to try it.");
  renderQuick();
 }
 @Override protected void onResume(){super.onResume();syncQuestMood(false);}
 @Override public void onWindowFocusChanged(boolean focused){super.onWindowFocusChanged(focused);if(focused)syncQuestMood(false);}
 @Override protected void onStop(){if(!BuildConfig.QUEST_EDITION&&activeMood!=null)stopMood("Mood refresh stopped when VelaVoice went to the background.");super.onStop();}
 boolean dark;
 int ink(){return dark?0xffe3f3eb:0xff173d31;}
 int muted(){return dark?0xffa8c3b6:0xff526e65;}
 int surface(){return dark?0xff182b24:Color.WHITE;}
 void styleInput(EditText e){e.setTextColor(ink());e.setHintTextColor(muted());e.setBackground(shape(dark?0xff21382e:0xfff4fff8,12));e.setPadding(dp(12),dp(10),dp(12),dp(10));}
 int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
 GradientDrawable shape(int color,int radius){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;}
 void style(Button b,boolean primary){b.setAllCaps(false);b.setTextSize(16);b.setTextColor(primary?Color.WHITE:ink());b.setBackground(shape(primary?0xff087654:(dark?0xff21382e:0xfff4fff8),16));b.setMinHeight(dp(56));b.setPadding(dp(12),dp(10),dp(12),dp(10));LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.setMargins(0,dp(5),0,dp(5));b.setLayoutParams(lp);}
 void selectTarget(boolean quest){
 if(questTarget!=quest){if(activeMood!=null)stopMood("Connection changed. Choose a mood again.");prefs.edit().putString(questTarget?"questHost":"pcHost",host.getText().toString()).apply();questTarget=quest;host.setText(prefs.getString(quest?"questHost":"pcHost",""));port.setText("9000");prefs.edit().putBoolean("questTarget",quest).putString("host",host.getText().toString()).putString("port","9000").apply();generation++;stopScan();queue.clear();devices.removeAllViews();scan.setEnabled(true);}
 if(BuildConfig.QUEST_EDITION&&quest){
   host.setText("127.0.0.1");port.setText("9000");host.setVisibility(View.GONE);port.setVisibility(View.GONE);scan.setVisibility(View.GONE);
   targetTitle.setText("This headset · standalone");networkStatus.setText("Selected automatically. In VRChat, enable OSC, then try a quick reply.");questButton.setEnabled(false);pcButton.setEnabled(true);return;
 }
 host.setVisibility(View.VISIBLE);port.setVisibility(View.VISIBLE);scan.setVisibility(View.VISIBLE);
 targetTitle.setText(quest?"Meta Quest · standalone":"PC VRChat / PCVR");host.setHint(quest?"Quest headset IP address":"VRChat PC IP address");questButton.setEnabled(!quest);pcButton.setEnabled(quest);scan.setText(quest?"Find Quest / VRChat on Wi-Fi":"Find VRChat on Wi-Fi");networkStatus.setText(quest?"Same Wi-Fi • Open VRChat and enable OSC. If discovery finds nothing, enter the headset IP from its Wi-Fi network details.":"Enable OSC in VRChat on your PC. Choose a discovered device or enter its IP.");
 }
 void creator(){new android.app.AlertDialog.Builder(this).setTitle("Meet the creator").setMessage("Ksyusha (Ксюша)\nCreator & developer of VelaVoice\n\nYour words, your way.\nAn independent accessibility companion for VRChat.\n\nVersion "+BuildConfig.VERSION_NAME+" • "+(BuildConfig.QUEST_EDITION?"Quest edition":"Android edition")).setPositiveButton("GitHub",(d,w)->{try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse("https://github.com/y2kbeatzz-dot/VelaVoice")));}catch(Exception e){Toast.makeText(this,"Could not open GitHub",Toast.LENGTH_SHORT).show();}}).setNegativeButton("Close",null).show();}
 void stopScan(){if(listener!=null){try{nsd.stopServiceDiscovery(listener);}catch(Exception ignored){}listener=null;}}
 void resolveNext(){if(resolving||queue.isEmpty())return;NsdServiceInfo s=queue.remove();resolving=true;int g=generation;try{nsd.resolveService(s,new NsdManager.ResolveListener(){public void onResolveFailed(NsdServiceInfo i,int e){runOnUiThread(()->{resolving=false;resolveNext();});} public void onServiceResolved(NsdServiceInfo i){runOnUiThread(()->{resolving=false;if(g==generation&&i.getHost() instanceof Inet4Address){String address=i.getHost().getHostAddress();if(seen.add(address)){Button b=new Button(MainActivity.this);b.setText(i.getServiceName()+" · "+address);style(b,false);b.setOnClickListener(v->{host.setText(address);port.setText("9000");prefs.edit().putString("host",address).putString(questTarget?"questHost":"pcHost",address).putString("port","9000").apply();networkStatus.setText("Device selected. Send a message to test.");});devices.addView(b);networkStatus.setText("VRChat found. Select a device.");}}resolveNext();});}});}catch(Exception e){resolving=false;resolveNext();}}
 void discover(){stopScan();int g=++generation;queue.clear();seen.clear();devices.removeAllViews();networkStatus.setText("Searching for VRChat on your Wi-Fi…");scan.setEnabled(false);nsd=(NsdManager)getSystemService(NSD_SERVICE);listener=new NsdManager.DiscoveryListener(){public void onDiscoveryStarted(String s){}public void onDiscoveryStopped(String s){}public void onServiceLost(NsdServiceInfo i){}public void onServiceFound(NsdServiceInfo i){if(i.getServiceName().toLowerCase(Locale.ROOT).startsWith("vrchat"))runOnUiThread(()->{if(g==generation){queue.add(i);resolveNext();}});}public void onStartDiscoveryFailed(String s,int e){runOnUiThread(()->{if(g==generation){stopScan();scan.setEnabled(true);networkStatus.setText("Discovery unavailable. Enter IP manually.");}});}public void onStopDiscoveryFailed(String s,int e){}};try{nsd.discoverServices("_oscjson._tcp.",NsdManager.PROTOCOL_DNS_SD,listener);handler.postDelayed(()->{if(g==generation){stopScan();scan.setEnabled(true);if(seen.isEmpty())networkStatus.setText("No VRChat found yet. Check OSC, Wi-Fi, or enter an IP.");}},6500);}catch(Exception e){stopScan();scan.setEnabled(true);networkStatus.setText("Discovery unavailable: "+e.getMessage());}}
 @Override protected void onDestroy(){generation++;stopScan();handler.removeCallbacksAndMessages(null);super.onDestroy();}

 private LinearLayout pane(){LinearLayout v=new LinearLayout(this);v.setOrientation(LinearLayout.VERTICAL);return v;}
 private void reflowQuest(int widthPx){
  if(questColumns==null||widthPx<=0)return;
  int widthDp=(int)(widthPx/getResources().getDisplayMetrics().density);
  boolean wide=widthDp>=720;
  if(wide!=questWide){
   questWide=wide;questColumns.setOrientation(wide?LinearLayout.HORIZONTAL:LinearLayout.VERTICAL);
   LinearLayout.LayoutParams board=new LinearLayout.LayoutParams(wide?0:-1,-2,wide?3f:0f);
   LinearLayout.LayoutParams tools=new LinearLayout.LayoutParams(wide?0:-1,-2,wide?2f:0f);
   tools.setMargins(wide?dp(16):0,wide?0:dp(12),0,0);
   questBoardPane.setLayoutParams(board);questToolsPane.setLayoutParams(tools);
  }
  int boardDp=wide?(int)((widthDp-16)*.6f):widthDp;
  int columns=boardDp>=500?4:boardDp>=355?3:2;
  if(columns!=questGridColumns){questGridColumns=columns;renderQuick();}
 }
 public void onCreate(Bundle b){prefs=getSharedPreferences("settings",0);String appearance=prefs.getString("appearance","system");dark=appearance.equals("dark")||(appearance.equals("system")&&(getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES);setTheme(dark?android.R.style.Theme_Material_NoActionBar:android.R.style.Theme_Material_Light_NoActionBar);super.onCreate(b);ManagedDiscord.INSTANCE.init(this);getWindow().setStatusBarColor(dark?0xff101d18:0xffeef4f0);getWindow().setNavigationBarColor(dark?0xff101d18:0xffeef4f0);getWindow().getDecorView().setSystemUiVisibility(dark?0:android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);prefs=getSharedPreferences("settings",0);items=new ArrayList<>(Arrays.asList(prefs.getString("phrases","Hello!|Yes|No|Thank you|I need a break|I am nonverbal|Please give me a moment").split("\\|")));ScrollView scroll=new ScrollView(this);LinearLayout root=new LinearLayout(this);root.setOrientation(1);root.setPadding(dp(20),dp(24),dp(20),dp(24));root.setFitsSystemWindows(true);root.setBackgroundColor(dark?0xff101d18:0xffeef4f0);scroll.setFillViewport(true);scroll.addView(root);setContentView(scroll);
 TextView title=new TextView(this);title.setText(BuildConfig.QUEST_EDITION?"VelaVoice Quest":"VelaVoice");title.setTextSize(32);title.setTextColor(ink());title.setTypeface(null,Typeface.BOLD);title.setPadding(0,0,0,dp(18));root.addView(title);TextView subtitle=new TextView(this);subtitle.setText(BuildConfig.QUEST_EDITION?"Headset companion · experimental":"Your words, your way.");subtitle.setTextSize(16);subtitle.setTextColor(muted());root.addView(subtitle);
 LinearLayout boardPane=root,toolsPane=root;
 if(BuildConfig.QUEST_EDITION){
  questColumns=pane();questBoardPane=pane();questToolsPane=pane();
  LinearLayout.LayoutParams col=new LinearLayout.LayoutParams(-1,-2);col.topMargin=dp(16);root.addView(questColumns,col);
  questColumns.addView(questBoardPane,new LinearLayout.LayoutParams(-1,-2));
  LinearLayout.LayoutParams tools=new LinearLayout.LayoutParams(-1,-2);tools.topMargin=dp(12);questColumns.addView(questToolsPane,tools);
  boardPane=questBoardPane;toolsPane=questToolsPane;
  questColumns.addOnLayoutChangeListener((view,l,t,r,bottom,oldL,oldT,oldR,oldBottom)->{if(r-l!=oldR-oldL)view.post(()->reflowQuest(view.getWidth()));});
 }
 LinearLayout network=new LinearLayout(this);network.setOrientation(1);network.setPadding(dp(16),dp(16),dp(16),dp(16));network.setBackground(shape(surface(),24));TextView networkTitle=new TextView(this);networkTitle.setText("Connect to VRChat");networkTitle.setTextSize(20);networkTitle.setTextColor(ink());networkTitle.setTypeface(null,Typeface.BOLD);network.addView(networkTitle);targetTitle=new TextView(this);targetTitle.setTextColor(ink());targetTitle.setTextSize(16);network.addView(targetTitle);questButton=new Button(this);questButton.setText("Connect to Meta Quest");style(questButton,true);network.addView(questButton);pcButton=new Button(this);pcButton.setText("Connect to PC / PCVR");style(pcButton,false);network.addView(pcButton);host=new EditText(this);host.setHint("VRChat IP address");host.setText(prefs.getString("host",BuildConfig.QUEST_EDITION?"127.0.0.1":""));styleInput(host);network.addView(host);port=new EditText(this);port.setHint("OSC port");port.setInputType(2);port.setText(prefs.getString("port","9000"));styleInput(port);network.addView(port);scan=new Button(this);scan.setText("Find VRChat on Wi-Fi");style(scan,true);scan.setOnClickListener(v->discover());network.addView(scan);devices=new LinearLayout(this);devices.setOrientation(1);network.addView(devices);networkStatus=new TextView(this);networkStatus.setTextColor(muted());network.addView(networkStatus);questTarget=prefs.getBoolean("questTarget",BuildConfig.QUEST_EDITION);questButton.setOnClickListener(v->selectTarget(true));pcButton.setOnClickListener(v->selectTarget(false));selectTarget(questTarget);LinearLayout.LayoutParams networkParams=new LinearLayout.LayoutParams(-1,-2);networkParams.setMargins(0,BuildConfig.QUEST_EDITION?0:dp(20),0,dp(12));toolsPane.addView(network,networkParams);addQuickBoard(boardPane);TextView board=new TextView(this);board.setText("What would you like to say?");board.setTextSize(22);board.setTextColor(ink());board.setTypeface(null,Typeface.BOLD);board.setPadding(0,dp(20),0,dp(8));boardPane.addView(board);phrases=new LinearLayout(this);phrases.setOrientation(1);boardPane.addView(phrases);render();TextView composer=new TextView(this);composer.setText("Say something else");composer.setTextSize(20);composer.setTypeface(null,Typeface.BOLD);composer.setTextColor(ink());composer.setPadding(0,dp(18),0,dp(8));toolsPane.addView(composer);message=new EditText(this);message.setHint("Type your message…");message.setMinLines(3);message.setGravity(android.view.Gravity.TOP);message.setPadding(dp(14),dp(14),dp(14),dp(14));styleInput(message);toolsPane.addView(message);Button send=new Button(this);send.setText("Send to VRChat");send.setOnClickListener(v->send(message.getText().toString()));style(send,true);toolsPane.addView(send);Button add=new Button(this);add.setText("Save phrase");add.setOnClickListener(v->{String s=message.getText().toString().trim();if(!s.isEmpty()&&!s.contains("|")&&s.length()<=144&&!items.contains(s)){items.add(s);save();}});style(add,false);toolsPane.addView(add);status=new TextView(this);status.setTextColor(ink());toolsPane.addView(status);Button appearanceButton=new Button(this);appearanceButton.setText("Appearance · "+appearance);style(appearanceButton,false);appearanceButton.setOnClickListener(v->new android.app.AlertDialog.Builder(this).setTitle("Appearance").setSingleChoiceItems(new String[]{"System","Light","Dark"},appearance.equals("dark")?2:appearance.equals("light")?1:0,(dialog,which)->{prefs.edit().putString("appearance",new String[]{"system","light","dark"}[which]).apply();dialog.dismiss();recreate();}).setNegativeButton("Cancel",null).show());toolsPane.addView(appearanceButton);Button about=new Button(this);about.setText("Meet the creator · Ksyusha (Ксюша)");style(about,false);about.setOnClickListener(v->creator());toolsPane.addView(about);}
 void save(){prefs.edit().putString("phrases",String.join("|",items)).apply();render();}
 void render(){phrases.removeAllViews();LinearLayout row=null;int index=0;int columns=BuildConfig.QUEST_EDITION?3:(getResources().getConfiguration().screenWidthDp>=600?3:2);int[] colors=dark?new int[]{0xff254537,0xff243b50,0xff48382d,0xff3e3450}:new int[]{0xffe5f5ec,0xffe8f0fa,0xfffaeee5,0xfff1eafa};for(String s:items){if(s.isEmpty())continue;Button b=new Button(this);b.setText(s);style(b,false);b.setMinHeight(dp(BuildConfig.QUEST_EDITION?132:100));b.setGravity(android.view.Gravity.START|android.view.Gravity.CENTER_VERTICAL);b.setBackground(shape(colors[index%colors.length],20));b.setOnClickListener(v->send(s));b.setOnLongClickListener(v->{new android.app.AlertDialog.Builder(this).setMessage("Remove phrase?").setPositiveButton("Remove",(d,w)->{items.remove(s);save();}).setNegativeButton("Cancel",null).show();return true;});if(index%columns==0){row=new LinearLayout(this);row.setOrientation(0);phrases.addView(row,new LinearLayout.LayoutParams(-1,-2));}LinearLayout.LayoutParams tile=new LinearLayout.LayoutParams(0,-2,1f);tile.setMargins(dp(4),dp(4),dp(4),dp(4));row.addView(b,tile);index++;}}
 static void osc(ByteArrayOutputStream out,String s)throws IOException{out.write(s.getBytes(StandardCharsets.UTF_8));out.write(0);while(out.size()%4!=0)out.write(0);}
 void send(String s){sendInternal(s,status,false,true);}
 void sendInternal(String s,TextView output,boolean moodUpdate,boolean report){sendInternal(s,output,moodUpdate,report,true);}
 void sendInternal(String s,TextView output,boolean moodUpdate,boolean report,boolean mayRetry){if(!moodUpdate)lastManual=android.os.SystemClock.elapsedRealtime();String h=host.getText().toString().trim(),p=port.getText().toString();if(h.isEmpty()||s.trim().isEmpty()||s.codePointCount(0,s.length())>144||s.indexOf(0)>=0){if(report)output.setText("Enter IP and a message up to 144 characters.");return;}int n;try{n=Integer.parseInt(p);if(n<1||n>65535)throw new Exception();}catch(Exception e){if(report)output.setText("Invalid port");return;}String route=h+":"+n;
 QuickTile current=!moodUpdate&&route.equals(activeMoodTarget)?activeMood:null;
 if(BuildConfig.QUEST_EDITION&&current!=null){
  try{
   android.content.Intent i=new android.content.Intent(this,MoodStatusService.class).setAction(MoodStatusService.REPLY);
   i.putExtra("id",current.id).putExtra("text",s).putExtra("host",h).putExtra("port",n);startService(i);
   if(report)output.setText("Reply queued below your mood status.");
  }catch(Exception e){if(report)output.setText("Could not send reply: "+e.getMessage());}
  return;
 }
 long gap=android.os.SystemClock.elapsedRealtime()-last;
 if(gap<1500){
  if(current!=null&&mayRetry){handler.postDelayed(()->{if(activeMood==current&&route.equals(moodTarget()))sendInternal(s,output,false,report,false);},1550-gap);return;}
  if(report)output.setText("Please wait before sending again.");return;
 }
 last=android.os.SystemClock.elapsedRealtime();
 final String payload=current==null?s:studioPayload(current,s);
 if(current!=null){quickReply=s;quickReplyUntil=last+8500;}prefs.edit().putString("host",h).putString(questTarget?"questHost":"pcHost",h).putString("port",p).apply();new Thread(()->{try(DatagramSocket socket=new DatagramSocket()){ByteArrayOutputStream out=new ByteArrayOutputStream();osc(out,"/chatbox/input");osc(out,",sTF");osc(out,payload);byte[] data=out.toByteArray();socket.send(new DatagramPacket(data,data.length,InetAddress.getByName(h),n));if(report)runOnUiThread(()->output.setText("Sent to network. Check VRChat."));}catch(Exception e){if(report)runOnUiThread(()->output.setText("Send failed: "+e.getMessage()));}}).start();}
}

import SwiftUI
import Network
import Combine

import Foundation
import Darwin

final class VoiceDiscovery: NSObject, ObservableObject, NetServiceBrowserDelegate, NetServiceDelegate {
 struct Device: Identifiable { let name: String; let host: String; var id: String { host } }
 @Published var devices: [Device] = []
 @Published var scanning = false
 @Published var detail = ""
 private var browser: NetServiceBrowser?
 private var services: [NetService] = []
 private var timeout: DispatchWorkItem?
 func start() {
  stop()
  devices = []; scanning = true; detail = "Looking for VRChat on your Wi-Fi…"
  let b = NetServiceBrowser(); browser = b; b.delegate = self
  b.searchForServices(ofType: "_oscjson._tcp.", inDomain: "local.")
  let task = DispatchWorkItem { [weak self] in
   guard let self = self else { return }
   self.stop()
   self.detail = self.devices.isEmpty ? "No VRChat found. Check local network permission, Wi-Fi and OSC, or enter an IP." : "Choose a device to use it."
  }
  timeout = task; DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: task)
 }
 func stop() {
  timeout?.cancel(); timeout = nil
  browser?.stop(); browser?.delegate = nil; browser = nil
  for s in services { s.stop(); s.delegate = nil }
  services.removeAll(); scanning = false
 }
 func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
  guard self.browser === browser, service.name.lowercased().hasPrefix("vrchat") else { return }
  services.append(service); service.delegate = self; service.resolve(withTimeout: 5)
 }
 func netServiceBrowser(_ browser: NetServiceBrowser, didNotSearch errorDict: [String:NSNumber]) {
  guard self.browser === browser else { return }
  stop(); detail = "Discovery unavailable. Check local network permission or enter an IP."
 }
 func netServiceDidResolveAddress(_ sender: NetService) {
  guard scanning, services.contains(where: { $0 === sender }) else { return }
  for data in sender.addresses ?? [] {
   let address: String? = data.withUnsafeBytes { raw in
    guard raw.count >= MemoryLayout<sockaddr_in>.size, let ptr = raw.baseAddress?.assumingMemoryBound(to: sockaddr.self), ptr.pointee.sa_family == sa_family_t(AF_INET) else { return nil }
    var output = [CChar](repeating: 0, count: Int(NI_MAXHOST))
    guard getnameinfo(ptr, socklen_t(data.count), &output, socklen_t(output.count), nil, 0, NI_NUMERICHOST) == 0 else { return nil }
    return String(cString: output)
   }
   if let address = address, !devices.contains(where: { $0.host == address }) {
    devices.append(Device(name: sender.name, host: address)); detail = "VRChat found. Select a device."
   }
  }
 }
}
@main struct VelaVoiceApp: App {
 var body: some Scene { WindowGroup { ContentView() } }
}
private struct MoodTile: Codable, Identifiable {
 let id: String
 var label: String
 var emoji: String
 var message: String
 let mood: Bool
 var payload: String { [emoji,message].map { $0.trimmingCharacters(in:.whitespacesAndNewlines) }.filter { !$0.isEmpty }.joined(separator:" ") }
 var valid: Bool { !label.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && !message.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && label.count <= 40 && emoji.count <= 8 && payload.unicodeScalars.count <= 144 && payload.components(separatedBy:"\n").count <= 9 && !payload.contains("\0") }
 static let starters: [MoodTile] = [
  MoodTile(id:"yes",label:"Yes",emoji:"✅",message:"Yes.",mood:false),
  MoodTile(id:"maybe",label:"Maybe",emoji:"🤔",message:"Maybe.",mood:false),
  MoodTile(id:"no",label:"No",emoji:"❌",message:"No.",mood:false),
  MoodTile(id:"thanks",label:"Thank you",emoji:"💚",message:"Thank you!",mood:false),
  MoodTile(id:"unsure",label:"I don’t know",emoji:"🤷",message:"I don’t know.",mood:false),
  MoodTile(id:"sorry",label:"I’m sorry",emoji:"🙏",message:"I’m sorry.",mood:false),
  MoodTile(id:"great",label:"Great day",emoji:"😄",message:"I’m having a great day.",mood:true),
  MoodTile(id:"good",label:"Good day",emoji:"🙂",message:"I’m having a good day.",mood:true),
  MoodTile(id:"okay",label:"Doing okay",emoji:"😐",message:"I’m doing okay.",mood:true),
  MoodTile(id:"rough",label:"Rough day",emoji:"😔",message:"I’m having a rough day.",mood:true),
  MoodTile(id:"space",label:"Need space",emoji:"🫶",message:"I need a little space right now.",mood:true),
  MoodTile(id:"listen",label:"Listening",emoji:"🎧",message:"I’m listening, just not talking.",mood:true),
  MoodTile(id:"low",label:"Low energy",emoji:"🪫",message:"I’m low on energy today.",mood:true),
  MoodTile(id:"overwhelmed",label:"Overstimulated",emoji:"🫧",message:"I’m overstimulated and need things a little quieter.",mood:true),
  MoodTile(id:"break",label:"Taking a break",emoji:"☕",message:"I’m taking a short break.",mood:true),
  MoodTile(id:"chat",label:"Up for chatting",emoji:"💬",message:"I’m up for chatting.",mood:true),
  MoodTile(id:"quiet",label:"Quiet tonight",emoji:"🌙",message:"I’m around, just quiet tonight.",mood:true),
  MoodTile(id:"checkin",label:"Check in on me",emoji:"💛",message:"I could use a little check-in today.",mood:true)
 ]
 static let extraIDs: Set<String> = ["listen","low","overwhelmed","break","chat","quiet","checkin"]
}
private struct MoodEditor: View {
 @Environment(\.dismiss) private var dismiss
 @State var tile: MoodTile
 let save: (MoodTile) -> Void
 var body: some View {
  NavigationStack {
   Form {
    TextField("Button label", text:$tile.label)
    TextField("Emoji (optional)", text:$tile.emoji)
    TextField("Chatbox message", text:$tile.message, axis:.vertical).lineLimit(2...6)
    Text("\(tile.payload.unicodeScalars.count) / 144 characters").font(.caption).foregroundStyle(.secondary)
   }.navigationTitle("Edit tile").toolbar {
    ToolbarItem(placement:.cancellationAction){Button("Cancel"){dismiss()}}
    ToolbarItem(placement:.confirmationAction){Button("Save"){save(tile);dismiss()}.disabled(!tile.valid)}
   }
  }
 }
}
struct ContentView: View {
 @Environment(\.scenePhase) private var scenePhase
 @Environment(\.openURL) private var openURL
 @StateObject private var discord=DiscordLink()
 @AppStorage("vela.studio.statuses") private var studioStatuses=""
 @AppStorage("vela.studio.seconds") private var studioSeconds=20
 @AppStorage("vela.studio.clock") private var studioClock=true
 @State private var studioOrigin=Date()
 @State private var showMacPair=false
 @State private var macPairCode=""
 @AppStorage("vela.quickBoard.v1") private var quickBoardData = ""
 @State private var quickEditing = false
 @State private var editingTile: MoodTile?
 @State private var activeMood: String?
 @State private var activeMoodTarget: String?
 @State private var lastManual = Date.distantPast
 @State private var replyText = ""
 @State private var replyUntil = Date.distantPast
 @State private var quickFeedback = ""
 private let moodTick = Timer.publish(every:3,on:.main,in:.common).autoconnect()
 private var quickTiles: [MoodTile] {
  let stored = (try? JSONDecoder().decode([MoodTile].self,from:Data(quickBoardData.utf8))) ?? []
  return MoodTile.starters.map { base in
   guard let edit=stored.first(where:{$0.id==base.id && $0.valid}) else { return base }
   return MoodTile(id:base.id,label:edit.label,emoji:edit.emoji,message:edit.message,mood:base.mood)
  }
 }
 private func stopMood(_ feedback: String = "Mood refresh stopped. The last message will expire.") {
  discord.pause();activeMood=nil;activeMoodTarget=nil;replyText="";replyUntil = .distantPast;quickFeedback=feedback
 }
 private func saveTile(_ tile: MoodTile) {
  guard tile.valid, let data=try? JSONEncoder().encode(quickTiles.map{$0.id==tile.id ? tile : $0}) else { return }
  if activeMood==tile.id { stopMood() }
  quickBoardData=String(decoding:data,as:UTF8.self);quickFeedback="Tile saved."
 }
 private func selectTile(_ tile: MoodTile) {
  if quickEditing { editingTile=tile;return }
  if !tile.mood { send(tile.payload,quick:true);return }
  guard !host.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty, let p=UInt16(port),p>0 else { quickFeedback="Enter a VRChat IP and port first.";return }
  studioOrigin=Date();activeMood=tile.id;activeMoodTarget="\(host):\(port)";replyText="";replyUntil = .distantPast
  send(composeChatbox(tile.payload,""),quick:true,isMood:true)
 }
 private func refreshMood() {

  guard scenePhase == .active, let id=activeMood, let tile=quickTiles.first(where:{$0.id==id}), Date().timeIntervalSince(lastManual)>=1.5 else { return }
  guard activeMoodTarget=="\(host):\(port)" else { stopMood("Connection changed. Choose a mood again.");return }
  let payload = composeChatbox(tile.payload,replyUntil>Date() ? replyText : "")
  if discord.sharing { Task { await discord.refresh() } }
  send(payload,quick:true,isMood:true,report:false)
 }
 private var customStatuses:[String] {
  Array(studioStatuses.split(whereSeparator:\.isNewline).prefix(12)).map {String($0.prefix(120)).trimmingCharacters(in:.whitespacesAndNewlines)}.filter{!$0.isEmpty}
 }
 private func composeChatbox(_ mood:String,_ reply:String)->String {
  var rows:[(String,String,Int)]=[]
  func add(_ label:String,_ value:String,_ minimum:Int){
   let single=value.replacingOccurrences(of:"\0",with:"").split(whereSeparator:\.isWhitespace).joined(separator:" ")
   if !single.isEmpty {rows.append((label,single,min(single.utf16.count,minimum)))}
  }
  add("I'm feeling: ",mood,18)
  if studioClock {add("My time: ",Date().formatted(.dateTime.hour().minute()),12)}
  let list=customStatuses
  if !list.isEmpty {
   let elapsed=max(0,Int(Date().timeIntervalSince(studioOrigin)))
   add("Status: ",list[studioSeconds>0 ? elapsed/studioSeconds % list.count : 0],12)
  }
  if discord.sharing,let current=discord.media {add(current.label+": ",current.text,10)}
  add("",reply,18)
  var room=144-max(0,rows.count-1)-rows.reduce(0){$0+$1.0.utf16.count+$1.2}
  for index in ([rows.count-1]+Array(rows.indices)) where rows.indices.contains(index) {
   let count=max(0,min(room,rows[index].1.utf16.count-rows[index].2));rows[index].2+=count;room-=count
  }
  func clip(_ text:String,_ limit:Int)->String {
   guard text.utf16.count>limit else{return text}
   var out="",used=0
   for c in text {let n=String(c).utf16.count;if used+n>=limit {break};out.append(c);used+=n}
   return out+"…"
  }
  return rows.map{$0.0+clip($0.1,$0.2)}.joined(separator:"\n")
 }
 private var chatboxStudio:some View {
  DisclosureGroup("Chatbox Studio") {
   VStack(alignment:.leading,spacing:10) {
    Text("Custom statuses, one per line").font(.caption)
    TextEditor(text:$studioStatuses).frame(minHeight:90).accessibilityLabel("Custom statuses")
     .onChange(of:studioStatuses){_,value in if value.count>1451{studioStatuses=String(value.prefix(1451))};studioOrigin=Date()}
    Picker("Rotate status",selection:$studioSeconds) {
     Text("Pin first").tag(0)
     ForEach([10,20,30,60],id:\.self){seconds in Text("\(seconds) seconds").tag(seconds)}
    }.onChange(of:studioSeconds){_,_ in studioOrigin=Date()}
    Toggle("Show My time",isOn:$studioClock)
    if discord.linked {
     Toggle("Share Discord media",isOn:Binding(get:{discord.sharing},set:{discord.setSharing($0)}))
     Button("Unlink Discord",role:.destructive){Task{await discord.unlink()}}
    }else{
     Button("Connect Discord"){macPairCode="";showMacPair=true}.disabled(discord.busy)
     Button("Use a hosted Vela Link"){Task{await discord.connect{_ = openURL($0)}}}.disabled(discord.busy)
    }
    if !discord.detail.isEmpty {Text(discord.detail).font(.caption).foregroundStyle(.secondary)}
   }
  }
 }
 private func quickGrid(_ isMood: Bool, extra: Bool = false) -> some View {
  LazyVGrid(columns:[GridItem(.adaptive(minimum:87),spacing:7)],spacing:7) {
   ForEach(quickTiles.filter{$0.mood==isMood && MoodTile.extraIDs.contains($0.id)==extra}) { tile in
    Button { selectTile(tile) } label: {
     VStack(spacing:2) {
      if !tile.emoji.isEmpty { Text(tile.emoji).font(.body).accessibilityHidden(true) }
      Text(tile.label).font(.caption.weight(.semibold)).multilineTextAlignment(.center)
     }.frame(maxWidth:.infinity,minHeight:44).padding(.horizontal,4).padding(.vertical,3)
     .foregroundStyle(.primary).background(emerald.opacity(activeMood==tile.id ? 0.28 : 0.12),in:RoundedRectangle(cornerRadius:12))
    }.buttonStyle(.plain)
     .accessibilityLabel(quickEditing ? "Edit " + tile.label : (tile.mood ? "Set mood status: " : "Send reply: ") + tile.label)
   }
  }
 }
 private var quickBoard: some View {
  VStack(alignment:.leading,spacing:8) {
   HStack { Text("Quick Board").font(.title3.bold());Spacer();Button(quickEditing ? "Done editing" : "Edit tiles"){quickEditing.toggle()} }
   Text("Quick replies").font(.caption.bold());quickGrid(false)
   Text("How I’m doing").font(.caption.bold());quickGrid(true)
   DisclosureGroup("More statuses") { quickGrid(true,extra:true).padding(.top,7) }
   chatboxStudio
   Button("Stop mood status"){stopMood()}.disabled(activeMood==nil)
   if let id=activeMood,let tile=quickTiles.first(where:{$0.id==id}) { Text("Mood status on: " + tile.payload).font(.caption) }
   if !quickFeedback.isEmpty { Text(quickFeedback).font(.caption).foregroundStyle(.secondary) }
   Text("Replies appear below your mood. On iPhone, refresh pauses when the app is in the background or the screen is locked.").font(.caption).foregroundStyle(.secondary)
  }.padding(14).background(.regularMaterial,in:RoundedRectangle(cornerRadius:20))
 }

 @Environment(\.colorScheme) private var colorScheme
 @AppStorage("appearance") private var appearance = "system"
 var emerald: Color { colorScheme == .dark ? Color(red:0.32,green:0.78,blue:0.59) : Color(red:0.03,green:0.46,blue:0.33) }
 var solidEmerald: Color { Color(red:0.03,green:0.46,blue:0.33) }
 @Environment(\.accessibilityReduceMotion) var reduceMotion
 @State private var editing = false
 @State private var showCreator = false
 @AppStorage("questTarget") private var questTarget = false
 @AppStorage("questHost") private var questHost = ""
 @AppStorage("pcHost") private var pcHost = ""
 func selectTarget(_ quest: Bool) { guard quest != questTarget else { return }; if questTarget { questHost = host } else { pcHost = host }; discovery.stop(); discovery.devices = []; discovery.detail = ""; questTarget = quest; host = quest ? questHost : pcHost; port = "9000"; status = "" }
 @StateObject private var discovery = VoiceDiscovery()
 let tileColors: [Color] = [.green,.blue,.orange,.purple]
 var phrases: [String] { saved.split(separator:"|").map(String.init) }

 @AppStorage("host") var host = ""
 @AppStorage("port") var port = "9000"
 @AppStorage("phrases") var saved = "Hello!|Yes|No|Thank you|I need a break|I am nonverbal|Please give me a moment"
 @State var message = ""
 @State var status = ""
 @State var last = Date.distantPast
 @State var connection: NWConnection?
 func osc(_ s: String) -> Data { var d = Data(s.utf8); d.append(0); while d.count % 4 != 0 { d.append(0) }; return d }
 func send(_ text: String, quick: Bool = false, isMood: Bool = false, report: Bool = true, mayRetry: Bool = true) {
  if !isMood { lastManual=Date() }
  let mood = isMood ? nil : quickTiles.first(where:{$0.id==activeMood && activeMoodTarget=="\(host):\(port)"})
  func feedback(_ value: String) { if report { if quick { quickFeedback=value } else { status=value } } }
  guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, text.count <= 144, !text.contains("\0"), let p = UInt16(port), p > 0, !host.isEmpty else { feedback("Enter a VRChat IP, valid port and message up to 144 characters."); return }
  let gap=Date().timeIntervalSince(last)
  if gap < 1.5 {
   if let mood=mood, mayRetry {
    let route="\(host):\(port)"
    DispatchQueue.main.asyncAfter(deadline:.now()+max(0.06,1.55-gap)){
     if activeMood==mood.id && activeMoodTarget==route && "\(host):\(port)"==route && scenePhase == .active {
      send(text,quick:quick,isMood:false,report:report,mayRetry:false)
     }
    }
    return
   }
   feedback("Please wait before sending again.");return
  }
  last = Date()
  let c = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue:p)!, using: .udp)
  connection?.cancel(); connection = c
  let payload = mood.map { composeChatbox($0.payload,text) } ?? text
  if mood != nil { replyText=text;replyUntil=Date().addingTimeInterval(8.5) }
  let data = osc("/chatbox/input") + osc(",sTF") + osc(payload)
  c.start(queue: .global())
  c.send(content: data, completion: .contentProcessed { error in DispatchQueue.main.async { feedback(error?.localizedDescription ?? "Sent to network. Check VRChat."); c.cancel() } })
 }
 var body: some View {
  NavigationStack {
   ScrollView {
    VStack(alignment:.leading,spacing:18) {
     VStack(alignment:.leading,spacing:4) {
      HStack(spacing:12) { Image(systemName:"bubble.left.and.bubble.right.fill").font(.title2).foregroundStyle(.white).frame(width:48,height:48).background(solidEmerald,in:RoundedRectangle(cornerRadius:16)); VStack(alignment:.leading,spacing:2) { Text("Your words, your way.").font(.title2.bold()); Text("Communication companion").font(.caption).foregroundStyle(.secondary) } }
      
     }.frame(maxWidth:.infinity,alignment:.leading)
     VStack(alignment:.leading,spacing:12) {
      Label("Connect to VRChat",systemImage:"wifi").font(.headline)
      Picker("Connection target", selection: Binding(get: { questTarget }, set: { selectTarget($0) })) {
       Text("PC / PCVR").tag(false)
       Text("Meta Quest").tag(true)
      }.pickerStyle(.segmented)
      Label(questTarget ? "Standalone Meta Quest" : "PC VRChat / PCVR", systemImage: questTarget ? "visionpro" : "desktopcomputer").font(.subheadline.bold())
      Text(questTarget ? "Open VRChat on your Quest, enable OSC, and use the same Wi-Fi as your phone. If discovery finds nothing, enter the headset IP from its Wi-Fi network details." : "Enable OSC on your PC and connect to the same Wi-Fi.").font(.subheadline).foregroundStyle(.secondary)
      Button { discovery.start() } label: {
       HStack { if discovery.scanning { ProgressView().tint(.white) } else { Image(systemName:"wifi") }; Text(discovery.scanning ? "Searching…" : (questTarget ? "Find Quest / VRChat on Wi-Fi" : "Find VRChat on Wi-Fi")); Spacer() }
        .frame(maxWidth:.infinity,minHeight:44)
      }.buttonStyle(.borderedProminent).tint(solidEmerald).disabled(discovery.scanning)
      if !discovery.detail.isEmpty { Text(discovery.detail).font(.caption).foregroundStyle(.secondary) }
      ForEach(discovery.devices) { device in
       Button { host = device.host; port = "9000"; status = "Device selected. Send a phrase to test."; discovery.stop() } label: {
        HStack { Image(systemName:"desktopcomputer"); VStack(alignment:.leading) { Text(device.name).fontWeight(.semibold); Text(device.host).font(.caption) }; Spacer(); Image(systemName:host == device.host ? "checkmark.circle.fill" : "chevron.right") }.frame(maxWidth:.infinity,minHeight:44)
       }.buttonStyle(.bordered)
      }
      Text("Manual connection").font(.caption.bold()).foregroundStyle(.secondary)
      TextField(questTarget ? "Quest headset IP address" : "VRChat PC IP address",text:$host).textFieldStyle(.roundedBorder).autocorrectionDisabled().textInputAutocapitalization(.never)
      TextField("OSC port",text:$port).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
     }.padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     quickBoard
     VStack(alignment:.leading,spacing:12) {
      HStack { Text("What would you like to say?").font(.title3.bold()); Spacer(); Button(editing ? "Done" : "Edit") { editing.toggle() } }
      Text("Choose a phrase to send to VRChat.").font(.subheadline).foregroundStyle(.secondary)
      LazyVGrid(columns:[GridItem(.adaptive(minimum:140),spacing:10)],spacing:10) {
       ForEach(phrases.indices,id:\.self) { index in
        let phrase = phrases[index]
        Button {
         if editing { saved = saved.split(separator:"|").map(String.init).filter{$0 != phrase}.joined(separator:"|") }
         else { send(phrase) }
        } label: {
         VStack(alignment:.leading,spacing:12) { Image(systemName: editing ? "minus.circle" : "arrow.up.right").font(.caption.bold()).foregroundStyle(emerald).padding(8).background(.thinMaterial,in:RoundedRectangle(cornerRadius:9)).accessibilityHidden(true); Text(phrase).font(.body.weight(.semibold)).fixedSize(horizontal:false,vertical:true) }
          .frame(maxWidth:.infinity,minHeight:80,alignment:.leading).padding(14)
          .foregroundStyle(.primary).background(tileColors[index % tileColors.count].opacity(colorScheme == .dark ? 0.27 : 0.15),in:RoundedRectangle(cornerRadius:20))
        }.buttonStyle(.plain).accessibilityLabel(editing ? "Remove "+phrase : phrase)
       }
      }
     }.padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     VStack(alignment:.leading,spacing:12) {
      HStack { Text("Say something else").font(.title3.bold()); Spacer(); Text("\(message.count) / 144").font(.caption).foregroundStyle(.secondary) }
      TextField("What would you like to say?",text:$message,axis:.vertical).lineLimit(3...6).padding(12).background(.background,in:RoundedRectangle(cornerRadius:12))
      Button { send(message) } label: { Text("Send to VRChat").frame(maxWidth:.infinity,minHeight:44) }.buttonStyle(.borderedProminent).tint(solidEmerald)
      Button("Save as phrase"){let p=message.trimmingCharacters(in:.whitespacesAndNewlines); if !p.isEmpty && !p.contains("|") && p.count <= 144 && !saved.split(separator:"|").contains(Substring(p)) {saved += "|" + p;status="Phrase saved."}}
      if !status.isEmpty { Text(status).font(.subheadline).foregroundStyle(.secondary) }
     }.padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     Picker("Appearance", selection: $appearance) { Text("System").tag("system"); Text("Light").tag("light"); Text("Dark").tag("dark") }.pickerStyle(.segmented).padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     Button { showCreator = true } label: {
      HStack(spacing:14) { Image(systemName:"person.crop.circle.fill").font(.largeTitle).foregroundStyle(emerald); VStack(alignment:.leading) { Text("Meet the creator").font(.headline); Text("Ksyusha (Ксюша)").font(.subheadline).foregroundStyle(.secondary) }; Spacer(); Image(systemName:"chevron.right") }
      .padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     }.buttonStyle(.plain)
    }.padding()
   }.background(LinearGradient(colors:[emerald.opacity(0.14),Color.clear],startPoint:.topLeading,endPoint:.bottomTrailing)).navigationTitle("VelaVoice").navigationBarTitleDisplayMode(.inline)
  }.preferredColorScheme(appearance == "dark" ? .dark : appearance == "light" ? .light : nil).tint(emerald).onDisappear { discovery.stop() }
  .onReceive(moodTick){ _ in refreshMood() }
  .onChange(of:scenePhase){_,phase in
   if phase != .active { discord.pause() }
   if phase == .background && activeMood != nil { quickFeedback="Mood refresh paused while VelaVoice is in the background." }
   if phase == .active && activeMood != nil { quickFeedback="Mood refresh resumed.";refreshMood() }
  }
  .onChange(of:host){_,_ in if activeMood != nil { stopMood("Connection changed. Choose a mood again.") } }
  .onChange(of:port){_,_ in if activeMood != nil { stopMood("Connection changed. Choose a mood again.") } }
  .alert("Pair with Vela Link on Mac",isPresented:$showMacPair) {
   SecureField("One-time Mac code",text:$macPairCode)
   Button("Pair"){let code=macPairCode.trimmingCharacters(in:.whitespacesAndNewlines);macPairCode="";Task{await discord.pairMac(code)}}
   Button("Cancel",role:.cancel){macPairCode=""}
  } message: { Text("Paste the one-time code from your Mac. Both devices must be on the same private Wi-Fi.") }
  .sheet(item:$editingTile){ tile in MoodEditor(tile:tile,save:saveTile) }
  .sheet(isPresented:$showCreator) { NavigationStack { ScrollView { VStack(alignment:.leading,spacing:20) {
    Image(systemName:"bubble.left.and.bubble.right.fill").font(.system(size:54)).foregroundStyle(.white).frame(width:96,height:96).background(solidEmerald,in:RoundedRectangle(cornerRadius:28))
    Text("Ksyusha (Ксюша)").font(.largeTitle.bold())
    Text("Creator & developer").font(.headline).foregroundStyle(emerald)
    Text("Your words, your way. VelaVoice is an independent accessibility companion for VRChat.").font(.body)
    Link(destination:URL(string:"https://github.com/y2kbeatzz-dot/VelaVoice")!) { Label("Project on GitHub",systemImage:"arrow.up.right.square").frame(maxWidth:.infinity,minHeight:44) }.buttonStyle(.borderedProminent).tint(solidEmerald)
    Text("Version 2.1.0 Beta 1 · iOS / iPadOS").font(.footnote).foregroundStyle(.secondary)
   }.frame(maxWidth:500,alignment:.leading).padding(24) }.navigationTitle("About VelaVoice").toolbar { ToolbarItem(placement:.confirmationAction) { Button("Done"){showCreator=false} } } }.tint(emerald) }
 }
}

import SwiftUI
import Network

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
struct ContentView: View {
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
 func send(_ text: String) {
  guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, text.count <= 144, !text.contains("\0"), let p = UInt16(port), p > 0, !host.isEmpty else { status = "Enter a VRChat IP, valid port and message up to 144 characters."; return }
  guard Date().timeIntervalSince(last) >= 1.5 else { status = "Please wait before sending again."; return }
  last = Date()
  let c = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue:p)!, using: .udp)
  connection?.cancel(); connection = c
  let data = osc("/chatbox/input") + osc(",sTF") + osc(text)
  c.start(queue: .global())
  c.send(content: data, completion: .contentProcessed { error in DispatchQueue.main.async { status = error?.localizedDescription ?? "Sent to network. Check VRChat."; c.cancel() } })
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
  .sheet(isPresented:$showCreator) { NavigationStack { ScrollView { VStack(alignment:.leading,spacing:20) {
    Image(systemName:"bubble.left.and.bubble.right.fill").font(.system(size:54)).foregroundStyle(.white).frame(width:96,height:96).background(solidEmerald,in:RoundedRectangle(cornerRadius:28))
    Text("Ksyusha (Ксюша)").font(.largeTitle.bold())
    Text("Creator & developer").font(.headline).foregroundStyle(emerald)
    Text("Your words, your way. VelaVoice is an independent accessibility companion for VRChat.").font(.body)
    Link(destination:URL(string:"https://github.com/y2kbeatzz-dot/VelaVoice")!) { Label("Project on GitHub",systemImage:"arrow.up.right.square").frame(maxWidth:.infinity,minHeight:44) }.buttonStyle(.borderedProminent).tint(solidEmerald)
    Text("Version 2.0.0 · iOS / iPadOS").font(.footnote).foregroundStyle(.secondary)
   }.frame(maxWidth:500,alignment:.leading).padding(24) }.navigationTitle("About VelaVoice").toolbar { ToolbarItem(placement:.confirmationAction) { Button("Done"){showCreator=false} } } }.tint(emerald) }
 }
}

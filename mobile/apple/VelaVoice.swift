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
 let emerald = Color(red:0.03,green:0.46,blue:0.33)
 @Environment(\.accessibilityReduceMotion) var reduceMotion
 @State private var editing = false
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
      HStack(spacing:12) { Image(systemName:"bubble.left.and.bubble.right.fill").font(.title2).foregroundStyle(.white).frame(width:48,height:48).background(emerald,in:RoundedRectangle(cornerRadius:16)); VStack(alignment:.leading,spacing:2) { Text("Your words, your way.").font(.title2.bold()); Text("Communication companion").font(.caption).foregroundStyle(.secondary) } }
      
     }.frame(maxWidth:.infinity,alignment:.leading)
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
          .foregroundStyle(.primary).background(tileColors[index % tileColors.count].opacity(0.15),in:RoundedRectangle(cornerRadius:20))
        }.buttonStyle(.plain).accessibilityLabel(editing ? "Remove "+phrase : phrase)
       }
      }
     }.padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     VStack(alignment:.leading,spacing:12) {
      HStack { Text("Say something else").font(.title3.bold()); Spacer(); Text("\(message.count) / 144").font(.caption).foregroundStyle(.secondary) }
      TextField("What would you like to say?",text:$message,axis:.vertical).lineLimit(3...6).padding(12).background(.background,in:RoundedRectangle(cornerRadius:12))
      Button { send(message) } label: { Text("Send to VRChat").frame(maxWidth:.infinity,minHeight:44) }.buttonStyle(.borderedProminent)
      Button("Save as phrase"){let p=message.trimmingCharacters(in:.whitespacesAndNewlines); if !p.isEmpty && !p.contains("|") && p.count <= 144 && !saved.split(separator:"|").contains(Substring(p)) {saved += "|" + p;status="Phrase saved."}}
      if !status.isEmpty { Text(status).font(.subheadline).foregroundStyle(.secondary) }
     }.padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     VStack(alignment:.leading,spacing:12) {
      Label("Connect to VRChat",systemImage:"wifi").font(.headline)
      Text("Enable OSC and connect to the same Wi-Fi.").font(.subheadline).foregroundStyle(.secondary)
      Button { discovery.start() } label: {
       HStack { if discovery.scanning { ProgressView().tint(.white) } else { Image(systemName:"wifi") }; Text(discovery.scanning ? "Searching…" : "Find VRChat on Wi-Fi"); Spacer() }
        .frame(maxWidth:.infinity,minHeight:44)
      }.buttonStyle(.borderedProminent).disabled(discovery.scanning)
      if !discovery.detail.isEmpty { Text(discovery.detail).font(.caption).foregroundStyle(.secondary) }
      ForEach(discovery.devices) { device in
       Button { host = device.host; port = "9000"; status = "Device selected. Send a phrase to test."; discovery.stop() } label: {
        HStack { Image(systemName:"desktopcomputer"); VStack(alignment:.leading) { Text(device.name).fontWeight(.semibold); Text(device.host).font(.caption) }; Spacer(); Image(systemName:host == device.host ? "checkmark.circle.fill" : "chevron.right") }.frame(maxWidth:.infinity,minHeight:44)
       }.buttonStyle(.bordered)
      }
      Text("Manual connection").font(.caption.bold()).foregroundStyle(.secondary)
      TextField("VRChat IP address",text:$host).textFieldStyle(.roundedBorder).autocorrectionDisabled().textInputAutocapitalization(.never)
      TextField("OSC port",text:$port).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
     }.padding(18).background(.regularMaterial,in:RoundedRectangle(cornerRadius:24))
     Text("Created by Ksyusha (Ксюша).").font(.footnote).foregroundStyle(.secondary)
    }.padding()
   }.background(LinearGradient(colors:[emerald.opacity(0.14),Color.clear],startPoint:.topLeading,endPoint:.bottomTrailing)).navigationTitle("VelaVoice").navigationBarTitleDisplayMode(.inline)
  }.tint(emerald).onDisappear { discovery.stop() }
 }
}

import SwiftUI
import Network
@main struct VelaVoiceApp: App {
 var body: some Scene { WindowGroup { ContentView() } }
}
struct ContentView: View {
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
  NavigationStack { ScrollView { VStack(alignment:.leading,spacing:16) {
   Text("Your words. Your way.").font(.title2)
   TextField("VRChat IP address", text:$host).textFieldStyle(.roundedBorder).autocorrectionDisabled().textInputAutocapitalization(.never)
   TextField("OSC port",text:$port).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
   LazyVGrid(columns:[GridItem(.adaptive(minimum:150))],spacing:12) {
    ForEach(saved.split(separator:"|").map(String.init),id:\.self) { phrase in Button { send(phrase) } label: { Text(phrase).frame(maxWidth:.infinity,minHeight:54) }.buttonStyle(.borderedProminent).contextMenu { Button("Remove",role:.destructive) { saved = saved.split(separator:"|").map(String.init).filter{$0 != phrase}.joined(separator:"|") } } }
   }
   TextField("Your message",text:$message,axis:.vertical).textFieldStyle(.roundedBorder)
   Button("Send to VRChat"){send(message)}.buttonStyle(.borderedProminent)
   Button("Save phrase"){let p=message.trimmingCharacters(in:.whitespacesAndNewlines); if !p.isEmpty && !p.contains("|") && p.count <= 144 && !saved.split(separator:"|").contains(Substring(p)) {saved += "|" + p;status="Phrase saved."}}
   Text(status).accessibilityLabel(status)
   Text("Enable OSC in VRChat and connect to the same Wi-Fi. Created by Ksyusha (Ксюша).").font(.footnote)
  }.padding() }.navigationTitle("VelaVoice") }.tint(.green)
 }
}

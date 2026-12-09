import Foundation
import Combine
import Security

private final class VelaNoRedirect: NSObject, URLSessionTaskDelegate {
 func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
@MainActor final class DiscordLink: ObservableObject {
 struct Media: Codable { let label: String; let text: String }
 private struct Reply: Codable {
  var authorization: String?
  var pollKey: String?
  var deviceKey: String?
  var media: Media?
  var error: String?
 }
 @Published private(set) var linked=false
 @Published private(set) var sharing=false
 @Published private(set) var media: Media?
 @Published private(set) var busy=false
 @Published private(set) var detail=""
 private static let timing = #"^\d+(?::\d{2}){1,2}/\d+(?::\d{2}){1,2} · "#
 private var mediaID=""
 private var firstSeen: TimeInterval=0
 @Published private(set) var mediaStatus=""
 func displayMedia()->Media? {
  guard let media else{return nil}
  if media.text.range(of:Self.timing,options:.regularExpression) != nil{return media}
  let secs=Int(max(0,ProcessInfo.processInfo.systemUptime-firstSeen))
  return Media(label:media.label,text:"Seen \(secs/60):\(String(format:"%02d",secs%60)) · "+media.text)
 }
 private func resetMedia(){media=nil;mediaID="";firstSeen=0;mediaStatus=""}
 private var device: String?
 private var fetching=false
 private var generation=0
 private let session=URLSession(configuration:.ephemeral,delegate:VelaNoRedirect(),delegateQueue:nil)
 private let account="velavoice.managed-discord.device"
 private let shareKey="velavoice.managed-discord.sharing"
 private var origin: URL? {
  guard let raw=Bundle.main.object(forInfoDictionaryKey:"VelaDiscordRelayOrigin") as? String,
        let c=URLComponents(string:raw), c.scheme=="https", c.host != nil, c.user==nil, c.password==nil,
        c.path=="" || c.path=="/", c.query==nil, c.fragment==nil else {return nil}
  return c.url
 }
 private func keyQuery()->[String:Any]{
  [kSecClass as String:kSecClassGenericPassword,kSecAttrAccount as String:account,kSecAttrService as String:"VelaVoice"]
 }
 private static func valid(_ key:String) -> Bool { key.range(of:"^[A-Za-z0-9_-]{43}$",options:.regularExpression) != nil }
 init(){
  var query=keyQuery();query[kSecReturnData as String]=true;query[kSecMatchLimit as String]=kSecMatchLimitOne
  var result: CFTypeRef?
  if SecItemCopyMatching(query as CFDictionary,&result)==errSecSuccess,let data=result as? Data,let value=String(data:data,encoding:.utf8),Self.valid(value){device=value;linked=true;sharing=UserDefaults.standard.bool(forKey:shareKey)}
 }
 private func save(_ key:String)->Bool {
  let query=keyQuery()
  var item=query;item[kSecValueData as String]=Data(key.utf8);item[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
  SecItemDelete(query as CFDictionary)
  return SecItemAdd(item as CFDictionary,nil)==errSecSuccess
 }
 private func request(_ path:String,method:String="GET",key:String?=nil) async throws -> (Int,Reply) {
  guard let base=origin,let url=URL(string:path,relativeTo:base)?.absoluteURL else {throw URLError(.unsupportedURL)}
  var req=URLRequest(url:url,timeoutInterval:8);req.httpMethod=method
  req.setValue("application/json",forHTTPHeaderField:"Accept")
  if let key{req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")}
  let (data,resp)=try await session.data(for:req)
  guard let http=resp as? HTTPURLResponse,data.count<=8192 else{throw URLError(.badServerResponse)}
  return (http.statusCode,try JSONDecoder().decode(Reply.self,from:data))
 }
 func connect(open:(URL)->Void) async {
  guard !busy, !linked else{return}
  guard origin != nil else {detail="One-click Discord isn’t online yet.";return}
  busy=true;defer{busy=false}
  do {
   let (status,start)=try await request("/v1/link/start",method:"POST")
   guard status==201,let key=start.pollKey,Self.valid(key),let address=start.authorization,let c=URLComponents(string:address),c.scheme=="https",c.host=="discord.com",c.port==nil,c.path=="/oauth2/authorize",c.user==nil,c.password==nil,let url=c.url else{throw URLError(.badServerResponse)}
   open(url);detail="Authorize on Discord, then return to VelaVoice."
   let deadline=Date().addingTimeInterval(300)
   while Date()<deadline {
    try await Task.sleep(for:.seconds(3))
    let (code,result)=try await request("/v1/link/finish",method:"POST",key:key)
    if code==202{continue}
    if result.error=="join_required"{detail="Join the VelaVoice Discord server first.";return}
    guard code==200,let linkedKey=result.deviceKey,Self.valid(linkedKey) else{throw URLError(.userAuthenticationRequired)}
    device=linkedKey;linked=true;setSharing(false)
    let remembered=save(linkedKey)
    detail=remembered ? "Discord linked. Media sharing is off until you turn it on." : "Discord linked for this session; Keychain wasn’t available."
    return
   }
   detail="Link expired. Try again."
  }catch{detail="Couldn’t link Discord. Try again."}
 }
 func setSharing(_ value:Bool){
  generation+=1;sharing=linked&&value;resetMedia();UserDefaults.standard.set(sharing,forKey:shareKey)
 }
 func pause(){generation+=1;resetMedia()}
 private func clear(){
  setSharing(false);device=nil;linked=false;SecItemDelete(keyQuery() as CFDictionary)
 }
 func unlink() async {
  setSharing(false)
  guard let token=device else{return}
  do{
   let (s,_)=try await request("/v1/device",method:"DELETE",key:token)
   guard s==200||s==401 else{throw URLError(.badServerResponse)}
   clear();detail="Discord unlinked."
  }catch{detail="Sharing is off. Try unlinking again when connected."}
 }
 func refresh() async {
  guard sharing,!fetching,let key=device else{return}
  let snapshot=generation
  fetching=true;defer{fetching=false}
  do{
   let (code,result)=try await request("/v1/media",key:key)
   guard snapshot==generation else{return}
   if code==401{clear();detail="Discord link expired.";return}
   let allowed=["Watching","Listening to"]
   if code==200,let value=result.media,allowed.contains(value.label),!value.text.isEmpty {
    let id=value.label+"\n"+value.text.replacingOccurrences(of:Self.timing,with:"",options:.regularExpression)
    if id != mediaID {mediaID=id;firstSeen=ProcessInfo.processInfo.systemUptime}
    media=value
    mediaStatus=value.text.range(of:Self.timing,options:.regularExpression) != nil ? "Discord supplied playback time." : "Discord didn’t provide timing. Seen shows time since detection."
   }else{resetMedia();mediaStatus=code==200 ? "Waiting for Discord Listening or Watching activity." : "Discord media is temporarily unavailable."}
  }catch{if snapshot==generation{resetMedia();mediaStatus="Discord media is temporarily unavailable."}}
 }
}

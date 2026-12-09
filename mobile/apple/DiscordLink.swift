import Foundation
import Combine
import Security
import CryptoKit

private final class VelaNoRedirect: NSObject, URLSessionTaskDelegate {
 func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

private final class VelaPinnedMac: NSObject, URLSessionTaskDelegate {
 let pin:String
 init(_ pin:String){self.pin=pin}
 func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void){completionHandler(nil)}
 func urlSession(_ session:URLSession,didReceive challenge:URLAuthenticationChallenge,completionHandler:@escaping (URLSession.AuthChallengeDisposition,URLCredential?)->Void){
  guard challenge.protectionSpace.authenticationMethod==NSURLAuthenticationMethodServerTrust,let trust=challenge.protectionSpace.serverTrust,
        let chain=SecTrustCopyCertificateChain(trust) as? [SecCertificate],chain.count==1,let leaf=chain.first else{completionHandler(.cancelAuthenticationChallenge,nil);return}
  let hex=SHA256.hash(data:SecCertificateCopyData(leaf) as Data).map{String(format:"%02x",$0)}.joined()
  guard hex==pin else{completionHandler(.cancelAuthenticationChallenge,nil);return}
  SecTrustSetPolicies(trust,SecPolicyCreateBasicX509())
  SecTrustSetAnchorCertificates(trust,[leaf] as CFArray)
  SecTrustSetAnchorCertificatesOnly(trust,true)
  guard SecTrustEvaluateWithError(trust,nil) else {completionHandler(.cancelAuthenticationChallenge,nil);return}
  completionHandler(.useCredential,URLCredential(trust:trust))
 }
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
 private var device: String?
 private var localBase:URL?
 private var localSession:URLSession?
 private var fetching=false
 private var generation=0
 private let session=URLSession(configuration:.ephemeral,delegate:VelaNoRedirect(),delegateQueue:nil)
 private let account="velavoice.managed-discord.device"
 private let shareKey="velavoice.managed-discord.sharing"
 private var origin: URL? {
  if let localBase{return localBase}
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
  if let base=UserDefaults.standard.string(forKey:"vela.localRelay"),let pin=UserDefaults.standard.string(forKey:"vela.localPin"),let url=Self.privateMac(base,pin){localBase=url;localSession=Self.pinSession(pin)}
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
  let (data,resp)=try await (localSession ?? session).data(for:req)
  guard let http=resp as? HTTPURLResponse,data.count<=8192 else{throw URLError(.badServerResponse)}
  return (http.statusCode,try JSONDecoder().decode(Reply.self,from:data))
 }
 private struct MacCode:Decodable {let origin:String;let pin:String;let pair:String}
 private static func privateMac(_ value:String,_ pin:String)->URL? {
  guard pin.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,
        let c=URLComponents(string:value),c.scheme=="https",c.port==47281,c.path==""||c.path=="/",c.user==nil,c.password==nil,c.query==nil,c.fragment==nil,
        let host=c.host else{return nil}
  let octets=host.split(separator:".").compactMap{UInt8($0)}
  guard octets.count==4, octets[0]==10 || (octets[0]==192&&octets[1]==168) || (octets[0]==172&&(16...31).contains(octets[1])) else{return nil}
  return c.url
 }
 private static func pinSession(_ pin:String)->URLSession {
  URLSession(configuration:.ephemeral,delegate:VelaPinnedMac(pin),delegateQueue:nil)
 }
 func pairMac(_ code:String) async {
  guard !busy,!linked else{return}
  busy=true;defer{busy=false}
  do{
   guard code.hasPrefix("VELALINK1."),code.count<=1000 else{throw URLError(.badURL)}
   var encoded=String(code.dropFirst(10)).replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")
   encoded+=String(repeating:"=",count:(4-encoded.count%4)%4)
   guard let data=Data(base64Encoded:encoded) else{throw URLError(.badURL)}
   let conf=try JSONDecoder().decode(MacCode.self,from:data)
   guard let base=Self.privateMac(conf.origin,conf.pin),Self.valid(conf.pair),
         let url=URL(string:"/v1/local/pair",relativeTo:base)?.absoluteURL else{throw URLError(.badURL)}
   var req=URLRequest(url:url,timeoutInterval:8);req.httpMethod="POST";req.setValue("Bearer "+conf.pair,forHTTPHeaderField:"Authorization")
   let pinned=Self.pinSession(conf.pin)
   let (body,response)=try await pinned.data(for:req)
   guard (response as? HTTPURLResponse)?.statusCode==200,body.count<=8192,let key=(try JSONDecoder().decode(Reply.self,from:body)).deviceKey,Self.valid(key) else{throw URLError(.userAuthenticationRequired)}
   localBase=base;localSession=pinned;device=key;linked=true;setSharing(false)
   UserDefaults.standard.set(conf.origin,forKey:"vela.localRelay");UserDefaults.standard.set(conf.pin,forKey:"vela.localPin")
   detail=save(key) ? "Mac linked. Turn on Share Discord media when ready." : "Mac linked for this session; Keychain wasn’t available."
  }catch{detail="Couldn’t pair with your Mac. Check Wi-Fi and try a current code."}
 }
 func connect(open:(URL)->Void) async {
  guard !busy, !linked,localBase==nil else{return}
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
  generation+=1;sharing=linked&&value;media=nil;UserDefaults.standard.set(sharing,forKey:shareKey)
 }
 func pause(){generation+=1;media=nil}
 private func clear(){
  setSharing(false);device=nil;linked=false;localBase=nil;localSession=nil;UserDefaults.standard.removeObject(forKey:"vela.localRelay");UserDefaults.standard.removeObject(forKey:"vela.localPin");SecItemDelete(keyQuery() as CFDictionary)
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
   media=code==200 && allowed.contains(result.media?.label ?? "") ? result.media:nil
  }catch{if snapshot==generation{media=nil}}
 }
}

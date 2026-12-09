import Foundation
import Security
import Darwin

let service="Vela Link Discord Bot"
let account=NSUserName()
guard let value=getpass("Paste the Vela Link bot token (hidden), then press Return: "),
      let token=String(validatingUTF8:value),!token.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {
 fputs("No token saved.\n",stderr);exit(1)
}
let lookup:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,kSecAttrAccount as String:account]
let entry:[String:Any]=[kSecValueData as String:Data(token.trimmingCharacters(in:.whitespacesAndNewlines).utf8)]
let status=SecItemUpdate(lookup as CFDictionary,entry as CFDictionary)
if status==errSecItemNotFound {
 let merged=lookup.merging(entry){_,b in b}
 guard SecItemAdd(merged as CFDictionary,nil)==errSecSuccess else {fputs("Could not add the bot token to Keychain.\n",stderr);exit(1)}
}else if status != errSecSuccess {fputs("Could not update the bot token in Keychain.\n",stderr);exit(1)}
print("Saved in your Mac Keychain.")

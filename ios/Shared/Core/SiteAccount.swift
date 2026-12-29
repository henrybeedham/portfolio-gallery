import Foundation
import Security

/// The site the app is signed in to, and the token that signs it in.
struct SiteAccount: Codable, Equatable, Sendable {
    var url: URL
    var title: String
    var token: String

    /// Kept in the Keychain, shared by the app, its widgets and the share extension.
    static func load() -> SiteAccount? {
        #if DEBUG
        if let account = fromLaunchEnvironment { return account }
        #endif
        var query = keychainQuery
        query[kSecReturnData] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data
        else { return nil }
        return try? JSONDecoder().decode(SiteAccount.self, from: data)
    }

    @discardableResult
    func save() -> Bool {
        guard let data = try? JSONEncoder().encode(self) else { return false }
        SecItemDelete(Self.keychainQuery as CFDictionary)
        var item = Self.keychainQuery
        item[kSecValueData] = data
        // Widgets refresh while the phone is locked; the token never leaves this device.
        item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    static func forget() {
        SecItemDelete(keychainQuery as CFDictionary)
    }

    private static var keychainQuery: [CFString: Any] {
        [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: "portfolio-gallery",
            kSecAttrAccount: "site",
            kSecAttrAccessGroup: AppGroup.id,
            kSecUseDataProtectionKeychain: true,
        ]
    }

    #if DEBUG
    /// Lets UI tests start signed in to a throwaway site.
    private static var fromLaunchEnvironment: SiteAccount? {
        let environment = ProcessInfo.processInfo.environment
        guard let site = environment["GALLERY_SITE"].flatMap(URL.init(string:)), let token = environment["GALLERY_TOKEN"]
        else { return nil }
        return SiteAccount(url: site, title: "Gallery", token: token)
    }
    #endif
}

/// What the app shares with its extensions.
enum AppGroup {
    static let id = Bundle.main.object(forInfoDictionaryKey: "AppGroup") as? String ?? ""

    static let container: URL =
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id)
        ?? URL.applicationSupportDirectory

    nonisolated(unsafe) static let defaults = UserDefaults(suiteName: id) ?? .standard

    static func folder(_ name: String) -> URL {
        let url = container.appending(path: name, directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }
}

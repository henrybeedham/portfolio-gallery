import CryptoKit
import Foundation

/// The last answer to each page the app has shown, so jobs, invoices and galleries can still be
/// read without a connection. It's emptied on signing out.
struct OfflineStore: Sendable {
    static let shared = OfflineStore(folder: AppGroup.folder("Offline"))

    let folder: URL

    /// Pages kept for reading offline. Settings aren't: they're only useful when they can be changed.
    private static let kept: Set<String> = [
        "session", "dashboard", "albums", "jobs", "invoices", "enquiries", "analytics", "search", "home", "galleries", "summary",
    ]

    static func keeps(_ path: String) -> Bool {
        let parts = path.prefix { $0 != "?" }.split(separator: "/")
        guard let first = parts.first, kept.contains(String(first)) else { return false }
        // Not a new job or invoice's starting point, or a one-off preview.
        return !["new", "preview", "pdf", "download", "settings", "csv"].contains { parts.dropFirst().contains(Substring($0)) }
    }

    private func file(_ path: String) -> URL {
        let name = SHA256.hash(data: Data(path.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder.appending(path: "\(name).json")
    }

    func save(_ data: Data, for path: String) {
        guard Self.keeps(path) else { return }
        var file = file(path)
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? file.setResourceValues(values)
    }

    func load(_ path: String) -> (data: Data, date: Date)? {
        guard Self.keeps(path) else { return nil }
        let file = file(path)
        guard let data = try? Data(contentsOf: file) else { return nil }
        let date = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
        return (data, date ?? .distantPast)
    }

    func clear() {
        for file in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
            try? FileManager.default.removeItem(at: file)
        }
    }
}

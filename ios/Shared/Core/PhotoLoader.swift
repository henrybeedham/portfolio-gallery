import CryptoKit
import ImageIO
import UIKit

/// Loads photos and keeps them on the phone, named by the photo rather than its address: a bucket's
/// signed addresses change every few hours, but the photo doesn't.
actor PhotoLoader {
    static let shared = PhotoLoader()

    private static let folder = AppGroup.folder("Photos")
    private static let limit = 600 * 1024 * 1024
    nonisolated(unsafe) private static let memory: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.totalCostLimit = 160 * 1024 * 1024
        return cache
    }()
    private var running: [String: Task<Data, Error>] = [:]

    static func name(_ image: ImageRef, _ size: ImageSize) -> String { "\(image.key)-\(size.rawValue)-\(image.v)" }

    nonisolated static func inMemory(_ name: String) -> UIImage? { memory.object(forKey: name as NSString) }

    /// The picture, decoded off the main thread at no more than `pixels` on its longest side.
    func image(_ image: ImageRef, _ size: ImageSize, pixels: CGFloat? = nil, api: API) async throws -> UIImage {
        try await picture(named: Self.name(image, size), pixels: pixels) { api.media(image, size) }
    }

    func picture(named name: String, pixels: CGFloat? = nil, request: @Sendable () -> URLRequest) async throws -> UIImage {
        if let known = Self.inMemory(name) { return known }
        let data = try await data(named: name, request: request)
        guard let picture = await Self.decode(data, pixels: pixels) else {
            try? FileManager.default.removeItem(at: Self.file(name))
            throw APIError.unreadable
        }
        Self.memory.setObject(picture, forKey: name as NSString, cost: Int(picture.size.width * picture.size.height * 4))
        return picture
    }

    private func data(named name: String, request: @Sendable () -> URLRequest) async throws -> Data {
        let file = Self.file(name)
        if let data = try? Data(contentsOf: file, options: .mappedIfSafe) {
            try? FileManager.default.setAttributes([.modificationDate: Date.now], ofItemAtPath: file.path)
            return data
        }
        if let task = running[name] { return try await task.value }
        let request = request()
        let task = Task {
            let (data, response): (Data, URLResponse)
            do { (data, response) = try await API.session.data(for: request) } catch { throw APIError.from(error) }
            try API.check(response, data)
            try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            return data
        }
        running[name] = task
        defer { running[name] = nil }
        return try await task.value
    }

    private static func file(_ name: String) -> URL {
        folder.appending(path: SHA256.hash(data: Data(name.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined())
    }

    @concurrent static func decode(_ data: Data, pixels: CGFloat?) async -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
        else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: pixels ?? 4096,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map { UIImage(cgImage: $0) }
    }

    /// Drops the photos looked at longest ago once they take too much space.
    func tidy() {
        let keys: [URLResourceKey] = [.contentModificationDateKey, .fileSizeKey]
        let files = (try? FileManager.default.contentsOfDirectory(at: Self.folder, includingPropertiesForKeys: keys)) ?? []
        var kept = files.compactMap { file -> (URL, Date, Int)? in
            guard let values = try? file.resourceValues(forKeys: Set(keys)) else { return nil }
            return (file, values.contentModificationDate ?? .distantPast, values.fileSize ?? 0)
        }
        var total = kept.reduce(0) { $0 + $1.2 }
        guard total > Self.limit else { return }
        kept.sort { $0.1 < $1.1 }
        for (file, _, size) in kept where total > Self.limit * 3 / 4 {
            try? FileManager.default.removeItem(at: file)
            total -= size
        }
    }

    func clear() {
        Self.memory.removeAllObjects()
        for file in (try? FileManager.default.contentsOfDirectory(at: Self.folder, includingPropertiesForKeys: nil)) ?? [] {
            try? FileManager.default.removeItem(at: file)
        }
    }

    /// The tiny blurred copy that comes with a photo, shown until its thumbnail arrives.
    static func placeholder(_ dataURL: String?) -> UIImage? {
        guard let dataURL, let comma = dataURL.firstIndex(of: ","), let data = Data(base64Encoded: String(dataURL[dataURL.index(after: comma)...]))
        else { return nil }
        return UIImage(data: data)
    }
}

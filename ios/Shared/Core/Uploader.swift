import AVFoundation
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// A photo or video on this phone, ready to send.
struct UploadFile: Sendable, Identifiable {
    let id = UUID()
    var url: URL
    var name: String
    var size: Int

    static let types: Set<String> = ["jpg", "jpeg", "png", "webp", "gif", "mp4", "m4v", "mov", "webm"]
    static let refusal = "Only photos, and MP4, MOV and WebM videos, can be uploaded."

    var isVideo: Bool { ["mp4", "m4v", "mov", "webm"].contains((name as NSString).pathExtension.lowercased()) }
    var mime: String {
        UTType(filenameExtension: (name as NSString).pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    }

    /// Copies a file into the app's own space. The site doesn't take HEIC or RAW, so a photo in any
    /// other format becomes a JPEG, with its date, caption and keywords kept.
    static func prepare(_ source: URL, named original: String? = nil) throws -> UploadFile {
        let folder = URL.temporaryDirectory.appending(path: "Uploads/\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var name = original ?? source.lastPathComponent
        let type = (name as NSString).pathExtension.lowercased()
        var destination = folder.appending(path: name)
        if types.contains(type) {
            try FileManager.default.copyItem(at: source, to: destination)
        } else {
            name = (name as NSString).deletingPathExtension + ".jpg"
            destination = folder.appending(path: name)
            guard let image = CGImageSourceCreateWithURL(source as CFURL, nil), CGImageSourceGetCount(image) > 0,
                let output = CGImageDestinationCreateWithURL(destination as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
            else { throw UploadProblem(message: "\(original ?? source.lastPathComponent): \(refusal)") }
            CGImageDestinationAddImageFromSource(
                output, image, 0, [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary)
            guard CGImageDestinationFinalize(output) else { throw UploadProblem(message: "\(name) couldn’t be read.") }
        }
        let size = try destination.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        return UploadFile(url: destination, name: name, size: size)
    }

    func discard() { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
}

struct UploadProblem: LocalizedError {
    var message: String
    var errorDescription: String? { message }
}

/// Sends files to an album the way the website does: in pieces to the site, or straight to its
/// bucket or Blob store when it has one. A dropped piece carries on from where it stopped.
struct Uploader: Sendable {
    let api: API
    let albumId: Int
    var sectionId: Int?

    private struct Plan: Decodable {
        var mode: String
        var chunkSize: Int?
        var key: String?
        var url: String?
        var method: String?
        var headers: [String: String]?
        var poster: Bool?
    }
    private struct Reply: Decodable {
        var photo: Photo?
    }

    /// `onBytes` is told how much of this file has arrived so far.
    @discardableResult
    func send(_ file: UploadFile, onBytes: @escaping @Sendable (Int) -> Void) async throws -> Photo {
        let plan = try await api.post(
            "albums/\(albumId)/upload/direct",
            ["action": "start", "name": .string(file.name), "type": .string(file.mime), "size": .int(file.size)], as: Plan.self)
        if plan.mode == "chunks" { return try await sendPieces(file, size: plan.chunkSize ?? 8 << 20, onBytes: onBytes) }
        guard let key = plan.key else { throw APIError.unreadable }
        try await sendDirect(file, plan, key, onBytes: onBytes)
        var finish: JSONValue = [
            "action": "finish", "key": .string(key), "name": .string(file.name), "sectionId": .optional(sectionId),
        ]
        if file.isVideo, plan.poster == true { finish = finish.setting("video", await Self.details(of: file.url)) }
        guard let photo = try await api.post("albums/\(albumId)/upload/direct", finish, as: Reply.self).photo
        else { throw APIError.unreadable }
        return photo
    }

    // MARK: Pieces to the site

    private func sendPieces(_ file: UploadFile, size: Int, onBytes: @escaping @Sendable (Int) -> Void) async throws -> Photo {
        let data = try await api.sendInPieces(
            "albums/\(albumId)/upload", file: file.url, name: file.name, size: file.size, piece: size,
            headers: sectionId.map { ["x-section-id": String($0)] } ?? [:], onBytes: onBytes)
        guard let photo = try (API.decode(data) as Reply).photo else { throw APIError.unreadable }
        return photo
    }

    // MARK: Straight to the storage

    private func sendDirect(_ file: UploadFile, _ plan: Plan, _ key: String, onBytes: @escaping @Sendable (Int) -> Void) async throws {
        var request: URLRequest
        if plan.mode == "direct", let url = plan.url.flatMap(URL.init(string:)) {
            request = URLRequest(url: url)
            request.httpMethod = plan.method ?? "PUT"
            for (name, value) in plan.headers ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
        } else if plan.mode == "blob" {
            request = try await blobRequest(file, key)
        } else {
            throw APIError.unreadable
        }
        request.timeoutInterval = 600
        let response: URLResponse
        do {
            (_, response) = try await API.session.upload(for: request, fromFile: file.url, delegate: UploadProgress(onBytes))
        } catch {
            throw APIError.from(error)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw UploadProblem(message: "\(file.name): the storage refused it (\(status)).")
        }
        onBytes(file.size)
    }

    /// Vercel Blob's client upload: the site gives a token for this one file, which goes straight to
    /// the store. The same requests `@vercel/blob/client` makes.
    private func blobRequest(_ file: UploadFile, _ key: String) async throws -> URLRequest {
        struct Grant: Decodable { var clientToken: String }
        let grant = try await api.post(
            "albums/\(albumId)/upload/blob",
            [
                "type": "blob.generate-client-token",
                "payload": ["pathname": .string(key), "clientPayload": nil, "multipart": false],
            ], as: Grant.self)
        var url = URLComponents(string: "https://vercel.com/api/blob/")!
        url.queryItems = [URLQueryItem(name: "pathname", value: key)]
        var request = URLRequest(url: url.url!)
        request.httpMethod = "PUT"
        request.setValue("Bearer \(grant.clientToken)", forHTTPHeaderField: "Authorization")
        request.setValue("13", forHTTPHeaderField: "x-api-version")
        request.setValue("private", forHTTPHeaderField: "x-vercel-blob-access")
        request.setValue(file.mime, forHTTPHeaderField: "x-content-type")
        request.setValue(String(file.size), forHTTPHeaderField: "x-content-length")
        let parts = grant.clientToken.split(separator: "_")
        if parts.count > 3 { request.setValue(String(parts[3]), forHTTPHeaderField: "x-vercel-blob-store-id") }
        return request
    }

    /// A frame, the size and the length, for a site without ffmpeg to read them.
    private static func details(of url: URL) async -> JSONValue {
        let asset = AVURLAsset(url: url)
        guard let track = try? await asset.loadTracks(withMediaType: .video).first,
            let (size, transform) = try? await track.load(.naturalSize, .preferredTransform)
        else { return [:] }
        let duration = (try? await asset.load(.duration).seconds) ?? 0
        let shown = CGRect(origin: .zero, size: size).applying(transform)
        var details: [String: JSONValue] = [
            "width": .int(Int(shown.width.magnitude)), "height": .int(Int(shown.height.magnitude)), "duration": .number(duration),
        ]
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 2048, height: 2048)
        // A little way in, past any fade from black.
        if let frame = try? await generator.image(at: CMTime(seconds: min(1, duration / 10), preferredTimescale: 600)).image {
            let data = NSMutableData()
            if let output = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) {
                CGImageDestinationAddImage(output, frame, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
                if CGImageDestinationFinalize(output) {
                    details["poster"] = .string("data:image/jpeg;base64,\((data as Data).base64EncodedString())")
                }
            }
        }
        return .object(details)
    }
}

private final class UploadProgress: NSObject, URLSessionTaskDelegate {
    let report: @Sendable (Int) -> Void
    init(_ report: @escaping @Sendable (Int) -> Void) { self.report = report }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64,
        totalBytesExpectedToSend: Int64
    ) {
        report(Int(totalBytesSent))
    }
}

extension API {
    /// Sends a file in pieces, so none is too big for a host or a slow connection, and gives back
    /// what the site says when it has the last one. A dropped piece carries on from where it stopped.
    func sendInPieces(
        _ path: String, file: URL, name: String, size: Int, piece: Int = 4 << 20, headers extra: [String: String] = [:],
        onBytes: @escaping @Sendable (Int) -> Void = { _ in }
    ) async throws -> Data {
        struct Reply: Decodable { var received: Int? }
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-_.!~*'()")
        var headers = extra
        headers["x-filename"] = name.addingPercentEncoding(withAllowedCharacters: allowed) ?? "file"
        headers["x-upload-id"] = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        headers["x-upload-size"] = String(size)
        var offset = 0
        var failures = 0
        while true {
            try Task.checkCancellation()
            try handle.seek(toOffset: UInt64(offset))
            let part = try handle.read(upToCount: piece) ?? Data()
            headers["x-upload-offset"] = String(offset)
            do {
                let start = offset
                let data = try await sendPiece(path, part, headers: headers) { onBytes(start + $0) }
                guard let received = try? (API.decode(data) as Reply).received else {
                    onBytes(size)
                    return data
                }
                offset = received
                onBytes(offset)
                failures = 0
            } catch {
                onBytes(offset)
                // A proxy or a restart answers 502–504; those, and a lost connection, are worth another try.
                let again =
                    switch error as? APIError {
                    case .unreachable: true
                    case .server(let status, _, _): status >= 500
                    default: false
                    }
                failures += 1
                guard again, failures <= 4 else { throw error }
                try await Task.sleep(for: .seconds(1 << failures))
            }
        }
    }

    private func sendPiece(_ path: String, _ piece: Data, headers: [String: String], onBytes: @escaping @Sendable (Int) -> Void) async throws
        -> Data
    {
        var request = request("POST", path, body: .bytes(piece, headers: headers))
        let body = request.httpBody ?? Data()
        request.httpBody = nil
        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await API.session.upload(for: request, from: body, delegate: UploadProgress(onBytes))
        } catch {
            throw APIError.from(error)
        }
        // 409 isn't a failure: it says where to carry on from.
        if (response as? HTTPURLResponse)?.statusCode != 409 { try API.check(response, data) }
        return data
    }
}

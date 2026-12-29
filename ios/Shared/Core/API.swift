import CryptoKit
import Foundation

enum APIError: LocalizedError, Equatable {
    /// No connection, or the site didn't answer.
    case unreachable
    /// The token no longer works: signed out on the site, or its password changed.
    case signedOut
    case server(status: Int, message: String, field: String?)
    case unreadable

    var errorDescription: String? {
        switch self {
        case .unreachable: "Couldn’t reach the site. Check your connection and try again."
        case .signedOut: "This device has been signed out. Sign in again."
        case .server(_, let message, _): message
        case .unreadable: "The site sent something this app can’t read. Update both, then try again."
        }
    }

    /// The form field a problem is about.
    var field: String? {
        if case .server(_, _, let field) = self { return field }
        return nil
    }

    static func from(_ error: Error) -> Error {
        guard let error = error as? URLError else { return error }
        return error.code == .cancelled ? CancellationError() : APIError.unreachable
    }
}

/// The site's JSON API for this app (`/api/app/v1`). It's the admin's own loads and actions, so
/// see `src/routes/api/app/v1/routes.ts` for what each path is.
struct API: Sendable {
    let account: SiteAccount

    static let session: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        // Only used for unlocking a gallery while previewing it as a visitor; gone when the app quits.
        configuration.httpCookieStorage = URLSessionConfiguration.ephemeral.httpCookieStorage
        configuration.timeoutIntervalForRequest = 30
        configuration.httpAdditionalHeaders = ["User-Agent": "Gallery for iOS"]
        return URLSession(configuration: configuration, delegate: KeepTokenHome(), delegateQueue: nil)
    }()

    enum Body: Sendable {
        case json(JSONValue)
        case form(MultipartForm)
        case bytes(Data, headers: [String: String])
    }

    func request(_ method: String = "GET", _ path: String, body: Body? = nil) -> URLRequest {
        let base = account.url.absoluteString.trimmingCharacters(in: ["/"])
        var request = URLRequest(url: URL(string: "\(base)/api/app/v1/\(path)") ?? account.url)
        request.httpMethod = method
        request.setValue("Bearer \(account.token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        switch body {
        case .json(let value):
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try? JSONEncoder().encode(value)
        case .form(let form):
            request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
            request.httpBody = form.data
            request.timeoutInterval = 120
        case .bytes(let data, let headers):
            request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
            for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
            request.httpBody = data
            request.timeoutInterval = 120
        case nil:
            break
        }
        return request
    }

    @discardableResult
    func data(_ method: String = "GET", _ path: String, body: Body? = nil) async throws -> Data {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await Self.session.data(for: request(method, path, body: body))
        } catch {
            throw APIError.from(error)
        }
        try Self.check(response, data)
        return data
    }

    static func check(_ response: URLResponse, _ data: Data) throws {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard !(200..<300).contains(status) else { return }
        if status == 401 { throw APIError.signedOut }
        struct Problem: Decodable {
            var message: String?
            var field: String?
        }
        let problem = try? JSONDecoder().decode(Problem.self, from: data)
        // A proxy's own error page, while the site restarts, isn't an answer from it.
        if problem?.message == nil, [502, 503, 504].contains(status) { throw APIError.unreachable }
        throw APIError.server(status: status, message: problem?.message ?? "Something went wrong.", field: problem?.field)
    }

    func get<Value: Decodable>(_ path: String, as type: Value.Type = Value.self) async throws -> Value {
        try Self.decode(try await data("GET", path))
    }

    @discardableResult
    func post(_ path: String, _ body: JSONValue) async throws -> Data {
        try await data("POST", path, body: .json(body))
    }

    func post<Value: Decodable>(_ path: String, _ body: JSONValue, as type: Value.Type) async throws -> Value {
        try Self.decode(try await data("POST", path, body: .json(body)))
    }

    @discardableResult
    func put(_ path: String, _ body: JSONValue) async throws -> Data {
        try await data("PUT", path, body: .json(body))
    }

    @discardableResult
    func delete(_ path: String) async throws -> Data {
        try await data("DELETE", path)
    }

    static func decode<Value: Decodable>(_ data: Data) throws -> Value {
        do {
            return try JSONDecoder().decode(Value.self, from: data)
        } catch {
            #if DEBUG
            print("Couldn’t read \(Value.self):", error)
            #endif
            throw APIError.unreadable
        }
    }

    /// Downloads to a temporary file named as the site names it, reporting progress as it goes.
    func download(_ path: String, as fallbackName: String, progress: (@Sendable (Double) -> Void)? = nil) async throws -> URL {
        try await Self.download(request("GET", path), as: fallbackName, progress: progress)
    }

    static func download(_ request: URLRequest, as fallbackName: String, progress: (@Sendable (Double) -> Void)? = nil)
        async throws -> URL
    {
        var request = request
        request.timeoutInterval = 300
        let watcher = progress.map(DownloadProgress.init)
        let file: URL
        let response: URLResponse
        do {
            (file, response) = try await session.download(for: request, delegate: watcher)
        } catch {
            throw APIError.from(error)
        }
        do {
            try check(response, (try? Data(contentsOf: file, options: .mappedIfSafe)) ?? Data())
        } catch {
            try? FileManager.default.removeItem(at: file)
            throw error
        }
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let suggested = response.suggestedFilename?.replacingOccurrences(of: "/", with: "-")
        let hasName = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") != nil
        let destination = folder.appending(path: hasName ? suggested ?? fallbackName : fallbackName)
        try FileManager.default.moveItem(at: file, to: destination)
        return destination
    }

    // MARK: Photos

    /// Where to load a photo's file from: its storage's signed address, or the site with the token.
    func media(_ image: ImageRef, _ size: ImageSize) -> URLRequest {
        if let direct = image.src?[size.rawValue], let url = URL(string: direct, relativeTo: account.url) {
            return siteRequest(url.absoluteURL)
        }
        let base = account.url.absoluteString.trimmingCharacters(in: ["/"])
        return siteRequest(URL(string: "\(base)/media/\(image.key)/\(size.rawValue)?v=\(image.v)") ?? account.url)
    }

    func hero(_ version: String, large: Bool) -> URLRequest {
        let base = account.url.absoluteString.trimmingCharacters(in: ["/"])
        return siteRequest(URL(string: "\(base)/site/hero/\(large ? "large" : "small")?v=\(version)") ?? account.url)
    }

    /// A page of the site, to open in a browser or share.
    func page(_ path: String) -> URL {
        let base = account.url.absoluteString.trimmingCharacters(in: ["/"])
        return URL(string: base + path) ?? account.url
    }

    /// Adds the token only to requests to the site itself, never to a storage provider.
    private func siteRequest(_ url: URL) -> URLRequest {
        var request = URLRequest(url: url)
        if url.isSameOrigin(as: account.url) {
            request.setValue("Bearer \(account.token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }
}

enum ImageSize: String, Sendable {
    case tiny, small, thumb, medium, preview, original
}

extension URL {
    func isSameOrigin(as other: URL) -> Bool {
        func port(_ url: URL) -> Int { url.port ?? (url.scheme?.lowercased() == "https" ? 443 : 80) }
        return scheme?.lowercased() == other.scheme?.lowercased() && host()?.lowercased() == other.host()?.lowercased()
            && port(self) == port(other)
    }
}

/// Photos in a bucket are redirects to it, and the site's token must not go along.
final class KeepTokenHome: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(Self.redirected(from: task.originalRequest, to: request))
    }

    static func redirected(from original: URLRequest?, to request: URLRequest) -> URLRequest {
        var request = request
        let token = original?.value(forHTTPHeaderField: "Authorization")
        let stays = original?.url.flatMap { from in request.url.map { $0.isSameOrigin(as: from) } } ?? false
        request.setValue(stays ? token : nil, forHTTPHeaderField: "Authorization")
        return request
    }
}

private final class DownloadProgress: NSObject, URLSessionTaskDelegate, URLSessionDownloadDelegate {
    let report: @Sendable (Double) -> Void
    nonisolated(unsafe) private var observation: NSKeyValueObservation?

    init(_ report: @escaping @Sendable (Double) -> Void) { self.report = report }

    func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {
        observation = task.progress.observe(\.fractionCompleted) { [report] progress, _ in report(progress.fractionCompleted) }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {}

    // A task's own delegate is asked instead of the session's.
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(KeepTokenHome.redirected(from: task.originalRequest, to: request))
    }
}

/// A form with files, for the few settings that take one.
struct MultipartForm: Sendable {
    private let boundary = "gallery-\(UUID().uuidString)"
    private var body = Data()

    var contentType: String { "multipart/form-data; boundary=\(boundary)" }
    var data: Data { body + Data("--\(boundary)--\r\n".utf8) }

    mutating func add(_ name: String, _ value: String) {
        body += Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".utf8)
    }

    mutating func add(_ name: String, file: Data, named fileName: String) {
        let safe = fileName.filter { !"\"\r\n\\".contains($0) }
        body += Data(
            "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"; filename=\"\(safe)\"\r\nContent-Type: application/octet-stream\r\n\r\n"
                .utf8)
        body += file
        body += Data("\r\n".utf8)
    }
}

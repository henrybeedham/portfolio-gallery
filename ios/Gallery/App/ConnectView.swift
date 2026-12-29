import AuthenticationServices
import CryptoKit
import SwiftUI

/// Where to find the site. Signing in itself happens on the site, in a browser sheet, so a passkey
/// or saved password works and the app never sees either.
struct ConnectView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette
    @Environment(\.webAuthenticationSession) private var browser
    @AppStorage("last-site") private var address = ""
    @State private var problem: String?
    @State private var isWorking = false
    @FocusState private var focused: Bool

    private var hasAddress: Bool { !address.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                Image(systemName: "photo.on.rectangle.angled")
                    .font(.system(size: 44, weight: .light))
                    .foregroundStyle(palette.tint)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 10) {
                    Text("Connect Your Site").font(.heading(38, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
                    Text("Enter the address of your Gallery site. You’ll sign in there, then come back here.")
                        .foregroundStyle(palette.muted)
                }
                if let notice = app.notice { Notice(notice, kind: .warning) }
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 4) {
                        TextField("photos.example.com", text: $address)
                            .keyboardType(.URL)
                            .textContentType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.go)
                            .focused($focused)
                            .onSubmit(connect)
                            .accessibilityLabel("Site address")
                            .padding(.leading, 16)
                            .frame(minHeight: 52)
                        if !address.isEmpty {
                            Button("Clear", systemImage: "xmark.circle.fill") {
                                address = ""
                                focused = true
                            }
                            .labelStyle(.iconOnly).foregroundStyle(palette.subtle).frame(width: 44, height: 44)
                        }
                    }
                    .background(palette.card, in: .rect(cornerRadius: 14))
                    .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(problem == nil ? palette.border : palette.danger) }
                    if let problem { Text(problem).font(.footnote).foregroundStyle(palette.danger) }
                }
                Button(action: connect) {
                    Group {
                        if isWorking { ProgressView().tint(palette.onTint) } else { Text("Continue") }
                    }
                    .frame(maxWidth: .infinity, minHeight: 32)
                }
                .buttonStyle(.glassProminent)
                .controlSize(.large)
                .foregroundStyle(hasAddress ? palette.onTint : palette.subtle)
                .disabled(isWorking || !hasAddress)
            }
            .padding(28)
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
            .containerRelativeFrame(.vertical, alignment: .center) { height, _ in height * 0.86 }
        }
        .scrollDismissesKeyboard(.interactively)
        .background(palette.background)
    }

    private func connect() {
        guard !isWorking else { return }
        problem = nil
        focused = false
        isWorking = true
        Task {
            defer { isWorking = false }
            do {
                try await app.signIn(SignIn.account(at: address) { url in
                    try await browser.authenticate(
                        using: url, callback: .customScheme(SignIn.scheme), preferredBrowserSession: nil, additionalHeaderFields: [:])
                })
            } catch ASWebAuthenticationSessionError.canceledLogin {
                // Closed the sheet: nothing to say.
            } catch {
                problem = error.localizedDescription
            }
        }
    }
}

/// OAuth with PKCE against the site itself, as its one built-in client.
enum SignIn {
    static let scheme = "portfolio-gallery"
    private static let client = "gallery-ios"
    private static let redirect = "portfolio-gallery://oauth"

    struct Problem: LocalizedError {
        var errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }

    /// What someone typed, as addresses to try: https unless they said otherwise, or it's a machine
    /// on their own network.
    static func addresses(_ text: String) throws -> [URL] {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let hasScheme = text.lowercased().hasPrefix("https://") || text.lowercased().hasPrefix("http://")
        guard let parts = URLComponents(string: hasScheme ? text : "https://\(text)"), let host = parts.host, !host.isEmpty,
            !host.contains(" ")
        else { throw Problem("That doesn’t look like a web address.") }
        func url(_ scheme: String) -> URL? {
            var clean = URLComponents()
            clean.scheme = scheme
            clean.host = host
            clean.port = parts.port
            return clean.url
        }
        let isLocal =
            host == "localhost" || host.hasSuffix(".local") || !host.contains(".")
            || host.wholeMatch(of: /(10|127)\.[\d.]+|192\.168\.[\d.]+|172\.(1[6-9]|2\d|3[01])\.[\d.]+/) != nil
        if hasScheme {
            if parts.scheme?.lowercased() == "http", !isLocal { return ["https"].compactMap(url) }
            return [parts.scheme!.lowercased()].compactMap(url)
        }
        return (isLocal ? ["http", "https"] : ["https"]).compactMap(url)
    }

    @MainActor static func account(at address: String, open: @MainActor (URL) async throws -> URL) async throws -> SiteAccount {
        let (site, card) = try await find(address)
        let verifier = Data((0..<32).map { _ in UInt8.random(in: .min ... .max) }).base64URL
        let state = UUID().uuidString
        var page = URLComponents(url: site.appending(path: "admin/oauth/authorize"), resolvingAgainstBaseURL: false)!
        page.queryItems = [
            "client_id": client, "redirect_uri": redirect, "response_type": "code", "code_challenge_method": "S256",
            "code_challenge": Data(SHA256.hash(data: Data(verifier.utf8))).base64URL, "state": state,
            "device": deviceName(),
        ].map(URLQueryItem.init)
        let back = try await open(page.url!)
        let answer = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { answer.first { $0.name == name }?.value }
        guard value("state") == state else { throw Problem("That sign-in didn’t come from here. Try again.") }
        guard let code = value("code") else { throw Problem(value("error_description") ?? "The site didn’t let the app in.") }

        var request = URLRequest(url: site.appending(path: "oauth/token"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode([
            "grant_type": "authorization_code", "code": code, "client_id": client, "redirect_uri": redirect,
            "code_verifier": verifier,
        ])
        struct Grant: Decodable {
            var access_token: String?
            var error_description: String?
        }
        let data: Data
        do { (data, _) = try await API.session.data(for: request) } catch { throw APIError.from(error) }
        let grant: Grant = try API.decode(data)
        guard let token = grant.access_token else { throw Problem(grant.error_description ?? "The site didn’t let the app in.") }
        return SiteAccount(url: site, title: card.title, token: token)
    }

    /// The first address with a Gallery site this app can talk to.
    private static func find(_ address: String) async throws -> (URL, SiteCard) {
        var failure: Error = APIError.unreachable
        for site in try addresses(address) {
            do {
                var request = URLRequest(url: site.appending(path: "api/app/v1"))
                request.timeoutInterval = 15
                request.setValue("application/json", forHTTPHeaderField: "Accept")
                let (data, response) = try await API.session.data(for: request)
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                guard status == 200, let card = try? JSONDecoder().decode(SiteCard.self, from: data), card.app == "portfolio-gallery"
                else {
                    failure = Problem(
                        "There’s no Gallery site there that the app can use. Check the address, that the site is up to date, and that iPhone App is on under Settings → Features.")
                    continue
                }
                guard card.api <= 1 else { throw Problem("This site is newer than the app. Update the app, then try again.") }
                // Follow a redirect to the site's real address (www, or http to https), so the token goes there.
                var home = URLComponents(url: response.url ?? site, resolvingAgainstBaseURL: false)!
                (home.path, home.query, home.fragment) = ("", nil, nil)
                return (home.url ?? site, card)
            } catch let problem as Problem {
                throw problem
            } catch {
                failure = APIError.from(error)
            }
        }
        throw failure
    }

    @MainActor private static func deviceName() -> String {
        // iOS gives apps only the model (“iPhone”), so the model it is tells two apart.
        let name = UIDevice.current.name
        return name.isEmpty ? UIDevice.current.model : name
    }
}

extension Data {
    var base64URL: String {
        base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
    }
}

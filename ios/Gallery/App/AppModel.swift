import SwiftUI
import WidgetKit

/// The site the app is signed in to, what's switched on there and how it looks.
@MainActor @Observable
final class AppModel {
    static let shared = AppModel()

    private(set) var account: SiteAccount?
    private(set) var session: SiteSession?
    private(set) var palette = Palette.standard
    /// Goes up when something was changed, so the screens showing it load again.
    private(set) var revision = 0
    /// Goes up when the heading font arrives, so the bars are drawn again with it.
    private(set) var look = 0
    /// Why the connect screen is showing, when it isn't because someone signed out.
    var notice: String?

    var api: API? { account.map(API.init) }

    private init() {
        FontStore.restore()
        account = SiteAccount.load()
        if account != nil, let kept = OfflineStore.shared.load("session"), let session = try? API.decode(kept.data) as SiteSession {
            use(session)
        }
        style()
    }

    func has(_ feature: Feature) -> Bool { session?.features[feature] ?? false }

    /// The admin's scheme: nil follows the phone.
    var colorScheme: ColorScheme? { Self.scheme(session?.appearance.admin.scheme) }
    static func scheme(_ name: String?) -> ColorScheme? { name == "light" ? .light : name == "dark" ? .dark : nil }

    /// Another theme of the site's, for a gallery that has its own.
    func palette(theme: String) -> Palette { session?.appearance.theme(theme).map(Palette.init) ?? palette }

    // MARK: Signing in and out

    func signIn(_ account: SiteAccount) async throws {
        let api = API(account: account)
        let data = try await api.data("GET", "session")
        let session: SiteSession = try API.decode(data)
        var account = account
        account.title = session.title
        account.save()
        notice = nil
        self.account = account
        OfflineStore.shared.save(data, for: "session")
        use(session)
        await loadFont(session, api)
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Signs this device out, on the site too when it can be reached.
    func signOut() async {
        if let api { _ = try? await api.delete("session") }
        forget()
    }

    /// The site says the token no longer works.
    func signedOut() {
        guard account != nil else { return }
        notice = APIError.signedOut.errorDescription
        forget()
    }

    private func forget() {
        SiteAccount.forget()
        account = nil
        session = nil
        palette = .standard
        OfflineStore.shared.clear()
        OfflineCopies.forget()
        FontStore.clear()
        Router.shared.reset()
        SpotlightIndex.clear()
        Task { await PhotoLoader.shared.clear() }
        WidgetCenter.shared.reloadAllTimelines()
    }

    // MARK: Keeping up

    /// Asks the site what's new: badges, features and its appearance.
    func refresh() async {
        guard let api else { return }
        do {
            let data = try await api.data("GET", "session")
            let session: SiteSession = try API.decode(data)
            guard self.account?.token == api.account.token else { return }
            OfflineStore.shared.save(data, for: "session")
            if session != self.session { use(session) }
            await loadFont(session, api)
        } catch APIError.signedOut {
            signedOut()
        } catch {
            // Shown by whichever screen needs the site; the last session still applies.
        }
    }

    /// Something was changed on the site: load what's on screen again, and the widgets.
    func changed() {
        revision += 1
        Task {
            await refresh()
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    private func use(_ session: SiteSession) {
        self.session = session
        if let theme = session.appearance.theme(session.appearance.admin.theme) { palette = Palette(theme) }
        style()
    }

    private func loadFont(_ session: SiteSession, _ api: API) async {
        if await FontStore.use(session.appearance.headingFont, from: api) { style() }
    }

    /// Bar titles are UIKit's, so they take their font and colour from its appearance.
    private func style() {
        let bar = UINavigationBar.appearance()
        bar.largeTitleTextAttributes = [
            .font: FontStore.uiFont(34, relativeTo: .largeTitle), .foregroundColor: palette.uiColor("text"),
        ]
        bar.titleTextAttributes = [
            .font: FontStore.uiFont(18, relativeTo: .headline), .foregroundColor: palette.uiColor("text"),
        ]
        look += 1
    }

    // MARK: Doing things

    /// Runs a change, says so, and loads what it affects again. Problems are shown as a toast.
    @discardableResult
    func perform(_ done: String? = nil, _ action: (API) async throws -> Void) async -> Bool {
        guard let api else { return false }
        do {
            try await action(api)
            changed()
            if let done { Toast.show(done) }
            return true
        } catch {
            failed(error)
            return false
        }
    }

    func failed(_ error: Error) {
        if error is CancellationError { return }
        if error as? APIError == .signedOut { return signedOut() }
        Toast.show(error.localizedDescription, isError: true)
    }
}

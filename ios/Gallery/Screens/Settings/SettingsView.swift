import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette
    @Environment(\.openURL) private var openURL

    var body: some View {
        ThemedList {
            Section("Site") {
                row(.homepage, "Homepage", "house")
                row(.contact, "Contact", "envelope")
                row(.newAlbums, "New Albums", "photo.badge.plus")
                row(.appearance, "Appearance", "paintpalette")
                row(.features, "Features", "switch.2")
            }
            Section("You") {
                row(.notifications, "Notifications", "bell")
                row(.signIn, "Sign-in", "key")
            }
            Section("Server") {
                row(.storage, "Storage", "internaldrive")
                row(.backups, "Backups", "clock.arrow.circlepath")
                if app.session?.updatesOffered == true {
                    row(.updates, "Updates", "arrow.down.circle").badge(app.session?.badges.updateAvailable == true ? "New" : nil)
                }
                row(.errors, "Errors", "ladybug").badge(app.session?.badges.openErrors ?? 0)
            }
            Section {
                if let account = app.account {
                    LabeledContent("Site") { Text(account.url.host() ?? "").foregroundStyle(palette.muted) }
                    Button("Open in Safari", systemImage: "safari") { openURL(account.url) }
                }
                Button("Sign Out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                    Task {
                        guard
                            await Confirm.ask(
                                "Sign Out?", "Copies kept on this device for reading offline are removed. Nothing on the site changes.",
                                action: "Sign Out")
                        else { return }
                        await app.signOut()
                    }
                }
            } header: {
                Text("This App")
            } footer: {
                if let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String { Text("Version \(version)") }
            }
        }
        .navigationTitle("Settings")
    }

    private func row(_ page: SettingsPage, _ label: String, _ icon: String) -> some View {
        NavigationLink(value: Route.settings(page)) { Label(label, systemImage: icon) }
    }
}

struct SettingsPageView: View {
    var page: SettingsPage

    var body: some View {
        content.navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder private var content: some View {
        switch page {
        case .general, .homepage: site("Homepage") { HomepageSettings(data: $0) }
        case .contact: site("Contact") { ContactSettings(data: $0) }
        case .newAlbums: site("New Albums") { AlbumDefaults(data: $0) }
        case .notifications: site("Notifications") { NotificationSettings(data: $0) }
        case .signIn: site("Sign-in") { SignInSettings(data: $0) }
        case .features: FeatureSettings().navigationTitle("Features")
        case .appearance: AppearanceView()
        case .storage: StorageView()
        case .backups: BackupsView()
        case .updates: UpdatesView()
        case .errors: ErrorsView()
        }
    }

    private func site(_ title: String, @ViewBuilder _ content: @escaping (SettingsData) -> some View) -> some View {
        ResourceView("settings", as: SettingsData.self, content: content).navigationTitle(title)
    }
}

extension SiteSettings {
    /// Every field, as the website's own form sends them: one left out would be cleared.
    var fields: [(String, String?)] {
        func on(_ value: Bool) -> String? { value ? "on" : nil }
        return [
            ("siteTitle", siteTitle), ("copyright", copyright), ("heroTitle", heroTitle), ("heroDescription", heroDescription),
            ("featuredAlbumId", featuredAlbumId.map(String.init)), ("galleriesIntro", galleriesIntro), ("aboutTitle", aboutTitle),
            ("aboutText", aboutText), ("contactEmail", contactEmail), ("contactPhone", contactPhone),
            ("showContactOnHome", on(showContactOnHome)), ("discordWebhook", discordWebhook), ("defaultDescription", defaultDescription),
            ("defaultAlbumTheme", defaultAlbumTheme), ("defaultAlbumScheme", defaultAlbumScheme), ("defaultLayout", defaultLayout),
            ("defaultSort", defaultSort), ("defaultPublic", on(defaultPublic)), ("defaultShowOnHome", on(defaultShowOnHome)),
            ("defaultExpiryDays", String(defaultExpiryDays)),
        ] + notifications.sorted { $0.key < $1.key }.map { ("notify-\($0.key)", on($0.value)) }
    }
}

extension AppModel {
    func save(_ settings: SiteSettings, hero: Data? = nil) async -> Bool {
        await perform("Settings saved") { api in
            var form = MultipartForm()
            form.add("action", "save")
            for case (let name, let value?) in settings.fields { form.add(name, value) }
            if let hero { form.add("heroImage", file: hero, named: "hero.jpg") }
            _ = try await api.data("POST", "settings", body: .form(form))
        }
    }
}

/// One page of the site's settings, saved all together.
struct SettingsForm<Content: View>: View {
    var data: SettingsData
    @Binding var settings: SiteSettings
    var hero: Data?
    var saved: () -> Void = {}
    @ViewBuilder var content: Content
    @State private var isSaving = false
    @Environment(AppModel.self) private var app

    var body: some View {
        ThemedForm { content }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    SaveButton(isWorking: isSaving) {
                        isSaving = true
                        Task {
                            if await app.save(settings, hero: hero) { saved() }
                            isSaving = false
                        }
                    }
                    .disabled(settings == data.current && hero == nil)
                }
            }
    }
}

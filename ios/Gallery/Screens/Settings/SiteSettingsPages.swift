import AuthenticationServices
import PhotosUI
import SwiftUI

struct HomepageSettings: View {
    var data: SettingsData
    @State private var settings: SiteSettings
    @State private var picked: PhotosPickerItem?
    @State private var hero: Data?
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    init(data: SettingsData) {
        self.data = data
        _settings = State(initialValue: data.current)
    }

    var body: some View {
        let hasHero = data.current.heroImage != nil || hero != nil
        SettingsForm(data: data, settings: $settings, hero: hero, saved: { hero = nil }) {
            Section {
                heroImage
                PhotosPicker(selection: $picked, matching: .images) {
                    Label(hasHero ? "Change Image" : "Choose Image", systemImage: "photo")
                }
                if hero != nil {
                    Button("Undo", systemImage: "arrow.uturn.backward") {
                        hero = nil
                        picked = nil
                    }
                } else if data.current.heroImage != nil {
                    Button("Remove Image", systemImage: "trash", role: .destructive) {
                        Task { await app.perform("Hero image removed") { try await $0.post("settings", ["action": "removeHero"]) } }
                    }
                }
            } header: {
                Text("Hero Image")
            } footer: {
                Text("Around 2400 × 1600, landscape.")
            }
            Section("Site") {
                TextInput("Site title", text: $settings.siteTitle)
                TextInput("Copyright text", text: $settings.copyright, note: "{year} and {title} are filled in.")
            }
            Section("Homepage") {
                TextInput("Hero title", text: $settings.heroTitle, note: "Alternate lines are set in italics.", lines: 2...4)
                TextInput("Hero description", text: $settings.heroDescription, lines: 2...6)
                Picker("Featured Album", selection: $settings.featuredAlbumId) {
                    Text("None").tag(Int?.none)
                    ForEach(data.featurable) { album in
                        Text(album.title + (album.locked ? " (password)" : "") + (album.expired ? " (expired)" : "")).tag(Int?.some(album.id))
                    }
                }
                TextInput("Galleries introduction", text: $settings.galleriesIntro, lines: 2...5)
                TextInput("About section title", text: $settings.aboutTitle)
                TextInput("About section text", text: $settings.aboutText, lines: 4...14)
            }
        }
        .task(id: picked) {
            guard let picked else { return }
            do {
                guard let data = try await picked.loadTransferable(type: Data.self) else { return }
                hero = await Self.shrink(data)
                if hero == nil { Toast.show("That image couldn’t be read.", isError: true) }
            } catch {
                app.failed(error)
            }
        }
    }

    @ViewBuilder private var heroImage: some View {
        if let hero, let image = UIImage(data: hero) {
            Image(uiImage: image).resizable().aspectRatio(contentMode: .fit).listRowInsets(EdgeInsets())
                .accessibilityLabel("The new hero image, not saved yet")
        } else if let version = data.current.heroImage {
            HeroImage(version: version).aspectRatio(3 / 2, contentMode: .fit).listRowInsets(EdgeInsets())
        }
    }

    /// The site keeps it at most 2400px, and some hosts take at most 4.5 MB in a request.
    @concurrent private static func shrink(_ data: Data) async -> Data? {
        await PhotoLoader.decode(data, pixels: 2400)?.jpegData(compressionQuality: 0.88)
    }
}

/// The picture behind the homepage's title.
struct HeroImage: View {
    var version: String
    var large = false
    @State private var image: UIImage?
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        palette.surface
            .overlay { if let image { Image(uiImage: image).resizable().aspectRatio(contentMode: .fill) } }
            .clipped()
            .accessibilityHidden(true)
            .task(id: version) {
                guard let api = app.api else { return }
                let (version, large) = (version, large)
                image = try? await PhotoLoader.shared.picture(named: "hero-\(large ? "large" : "small")-\(version)", pixels: large ? 2400 : 1200) {
                    api.hero(version, large: large)
                }
            }
    }
}

struct ContactSettings: View {
    var data: SettingsData
    @State private var settings: SiteSettings

    init(data: SettingsData) {
        self.data = data
        _settings = State(initialValue: data.current)
    }

    var body: some View {
        SettingsForm(data: data, settings: $settings) {
            Section {
                TextInput("Contact email", text: $settings.contactEmail)
                    .keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextInput("Contact phone", text: $settings.contactPhone).keyboardType(.phonePad)
                Toggle("Show on the Homepage", isOn: $settings.showContactOnHome)
            }
        }
    }
}

struct AlbumDefaults: View {
    var data: SettingsData
    @State private var settings: SiteSettings
    @State private var days: String
    @Environment(AppModel.self) private var app

    init(data: SettingsData) {
        self.data = data
        _settings = State(initialValue: data.current)
        _days = State(initialValue: data.current.defaultExpiryDays > 0 ? String(data.current.defaultExpiryDays) : "")
    }

    var body: some View {
        let site = data.themes.first { $0.id == app.session?.appearance.site.theme }?.name ?? "default"
        SettingsForm(data: data, settings: $settings) {
            Section {
                TextInput("Default description", text: $settings.defaultDescription, prompt: "Markdown supported", lines: 3...10)
            }
            Section("Look") {
                ThemePickerRow(
                    title: "Theme", themes: data.themes, selection: $settings.defaultAlbumTheme,
                    scheme: settings.defaultAlbumScheme.isEmpty ? app.session?.appearance.site.scheme ?? "system" : settings.defaultAlbumScheme,
                    inherit: "Site (\(site))")
                Picker("Colour Scheme", selection: $settings.defaultAlbumScheme) {
                    Text("Site").tag("")
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
                Picker("Layout", selection: $settings.defaultLayout) {
                    Text("Grid").tag("grid")
                    Text("Masonry").tag("masonry")
                }
                Picker("Sort Order", selection: $settings.defaultSort) {
                    Text("Oldest first").tag("oldest")
                    Text("Newest first").tag("newest")
                    Text("Random").tag("random")
                }
            }
            Section("Who Can See It") {
                Field("Expires after (days)", note: "Counted from the day the album is created.") {
                    TextField("Never", text: $days).keyboardType(.numberPad)
                        .onChange(of: days) { settings.defaultExpiryDays = min(max(Int(days) ?? 0, 0), 3650) }
                }
                Toggle("Public by Default", isOn: $settings.defaultPublic)
                Toggle("Show on Homepage by Default", isOn: $settings.defaultShowOnHome)
            }
        }
    }
}

struct NotificationSettings: View {
    var data: SettingsData
    @State private var settings: SiteSettings
    @State private var isTesting = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette
    @Environment(\.openURL) private var openURL

    private static let kinds: [(id: String, label: String, note: String?, feature: Feature?)] = [
        ("enquiry", "New enquiries", nil, .enquiries),
        ("albumDownload", "Full album downloads", nil, nil),
        ("sectionDownload", "Section downloads", nil, nil),
        ("selectionDownload", "Selected photos downloaded", nil, nil),
        ("photoDownload", "Single photo downloads", "Batched per album, once a minute.", nil),
        ("error", "Errors", nil, nil),
        ("update", "Back online after an update", nil, nil),
    ]

    init(data: SettingsData) {
        self.data = data
        _settings = State(initialValue: data.current)
    }

    var body: some View {
        SettingsForm(data: data, settings: $settings) {
            Section("Notify Me About") {
                ForEach(Self.kinds.filter { $0.feature.map(app.has) ?? true }, id: \.id) { kind in
                    Toggle(isOn: Binding { settings.notifications[kind.id] ?? true } set: { settings.notifications[kind.id] = $0 }) {
                        Text(kind.label)
                        if let note = kind.note { Text(note) }
                    }
                }
            }
            Section {
                ForEach(data.push.devices) { device in
                    RowText(device.name, "Added \(Format.dateTime(device.createdAt))")
                        .swipeActions { Button("Remove", systemImage: "trash") { remove(device) }.tint(.red) }
                }
                if !data.push.devices.isEmpty { Button("Send Test", systemImage: "bell.badge", action: test).unavailable(isTesting) }
                Button("Open the Site in Safari", systemImage: "safari") {
                    if let api = app.api { openURL(api.page("/admin/settings#notifications")) }
                }
            } header: {
                Text("Devices")
            } footer: {
                Text(
                    "The site sends notifications to its own Home Screen app. In Safari, tap Share, then Add to Home Screen, open it from there and turn notifications on in Settings."
                )
            }
            Section {
                TextInput("Webhook URL", text: $settings.discordWebhook, prompt: "https://discord.com/api/webhooks/…",
                    note: "Channel settings → Integrations → Webhooks.")
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Send Test", systemImage: "paperplane") {
                    Task {
                        await app.perform("Test message sent to Discord") {
                            try await $0.post("settings", ["action": "testWebhook", "discordWebhook": .string(settings.discordWebhook)])
                        }
                    }
                }
                .unavailable(settings.discordWebhook.isEmpty)
            } header: {
                Text("Discord")
            }
        }
    }

    private func remove(_ device: SettingsData.Push.Device) {
        Task {
            guard
                await Confirm.ask(
                    "Stop Notifying “\(device.name)”?", "It won’t get notifications until they’re turned on again from that device.",
                    action: "Remove Device")
            else { return }
            await app.perform("Removed “\(device.name)”") { try await $0.post("push", ["action": "unsubscribe", "id": .int(device.id)]) }
        }
    }

    private func test() {
        struct Sent: Decodable { var sent: Int }
        guard let api = app.api else { return }
        isTesting = true
        Task {
            defer { isTesting = false }
            do {
                let sent = try await api.post("push", ["action": "test"], as: Sent.self).sent
                if sent > 0 {
                    Toast.show("Test sent to \(sent == 1 ? "one device" : "\(sent) devices")")
                } else {
                    Toast.show("No device accepted the test. Try turning notifications on again.", isError: true)
                }
            } catch {
                app.failed(error)
            }
        }
    }
}

struct SignInSettings: View {
    var data: SettingsData
    @State private var username: String
    @State private var current = ""
    @State private var password = ""
    @State private var again = ""
    @State private var isSaving = false
    @State private var passkeyName = ""
    @State private var isAdding = false
    @Environment(AppModel.self) private var app
    @Environment(\.webAuthenticationSession) private var browser

    init(data: SettingsData) {
        self.data = data
        _username = State(initialValue: data.username)
    }

    var body: some View {
        let minimum = app.session?.minPasswordLength ?? 10
        ThemedForm {
            Section {
                ForEach(data.passkeys) { passkey in
                    RowText(
                        passkey.name,
                        "Added \(Format.dateTime(passkey.createdAt)) · \(passkey.lastUsedAt.map { "last used \(Format.dateTime($0))" } ?? "never used")"
                    )
                    .swipeActions { Button("Remove", systemImage: "trash") { remove(passkey) }.tint(.red) }
                }
                TextInput("Name", text: $passkeyName, prompt: UIDevice.current.model)
                Button("Add Passkey", systemImage: "person.badge.key", action: addPasskey).unavailable(isAdding)
            } header: {
                Text("Passkeys")
            } footer: {
                Text("Sign in with Face ID, Touch ID or your passcode. A passkey belongs to the site’s own address, so the site’s page opens here to make it.")
            }
            Section {
                TextInput("Username", text: $username).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                Field("Current password") { SecureField("", text: $current).textContentType(.password) }
                Field("New password", note: "At least \(minimum) characters.") {
                    SecureField("", text: $password).textContentType(.newPassword)
                }
                Field("New password again", error: !again.isEmpty && again != password ? "The new passwords don’t match." : nil) {
                    SecureField("", text: $again).textContentType(.newPassword)
                }
                Button("Change Password", action: save)
                    .unavailable(isSaving || current.isEmpty || password.count < minimum || password != again)
            } header: {
                Text("Username and Password")
            } footer: {
                Text("Changing them signs out every browser. Locked out? Start the site with RESET_ADMIN_PASSWORD set to a new password.")
            }
        }
    }

    private func save() {
        isSaving = true
        Task {
            let changed = await app.perform("Sign-in details changed. Other devices have been signed out.") {
                try await $0.post(
                    "account",
                    ["action": "change", "current": .string(current), "username": .string(username), "password": .string(password)])
            }
            if changed { (current, password, again) = ("", "", "") }
            isSaving = false
        }
    }

    private func addPasskey() {
        guard let api = app.api, var page = URLComponents(url: api.page("/admin/app/passkey"), resolvingAgainstBaseURL: false) else { return }
        let name = passkeyName.trimmingCharacters(in: .whitespaces)
        page.queryItems = [URLQueryItem(name: "name", value: name.isEmpty ? UIDevice.current.model : name)]
        isAdding = true
        Task {
            defer { isAdding = false }
            do {
                let back = try await browser.authenticate(
                    using: page.url!, callback: .customScheme(SignIn.scheme), preferredBrowserSession: nil, additionalHeaderFields: [:])
                guard back.query()?.contains("added=1") == true else { return }
                passkeyName = ""
                app.changed()
                Toast.show("Passkey added")
            } catch ASWebAuthenticationSessionError.canceledLogin {
                // Closed the sheet: one may still have been made just before.
                app.changed()
            } catch {
                app.failed(error)
            }
        }
    }

    private func remove(_ passkey: SettingsData.Passkey) {
        Task {
            guard
                await Confirm.ask(
                    "Remove “\(passkey.name)”?",
                    "It can no longer sign in here. Delete it from the device’s password manager too, or it will keep being offered.",
                    action: "Remove Passkey")
            else { return }
            await app.perform("Removed “\(passkey.name)”") { try await $0.post("passkeys", ["action": "delete", "id": .string(passkey.id)]) }
        }
    }
}

struct FeatureSettings: View {
    private struct Answer: Codable, Sendable { var features: Features }

    var body: some View {
        ResourceView("features", as: Answer.self) { FeatureForm(start: $0.features) }
    }
}

private struct FeatureForm: View {
    var start: Features
    @State private var features: Features
    @State private var isSaving = false
    @Environment(AppModel.self) private var app

    init(start: Features) {
        self.start = start
        _features = State(initialValue: start)
    }

    var body: some View {
        ThemedForm {
            group("Work", [.jobs, .invoices, .enquiries, .analytics])
            group("Apps", [.lightroom, .app, .widgets, .mcp])
            Section {} footer: { Text("Nothing is deleted when a feature is off.") }
        }
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                SaveButton(isWorking: isSaving, action: save).disabled(features == start)
            }
        }
    }

    private func group(_ title: String, _ list: [Feature]) -> some View {
        Section(title) {
            ForEach(list, id: \.self) { feature in
                Toggle(isOn: $features[feature]) {
                    Text(feature.label)
                    if let note = feature.note { Text(note) }
                }
            }
        }
    }

    private func save() {
        Task {
            if !features[.app] {
                guard
                    await Confirm.ask(
                        "Turn Off the iPhone App?",
                        "This app stops working straight away, on every device. Turn it back on from the site’s own settings.",
                        action: "Turn Off")
                else { return }
            }
            isSaving = true
            let values = JSONValue.object(Dictionary(uniqueKeysWithValues: Feature.allCases.map { ($0.rawValue, .bool(features[$0])) }))
            await app.perform("Features saved") { try await $0.post("features", values) }
            isSaving = false
        }
    }
}

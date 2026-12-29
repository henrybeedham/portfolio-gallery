import SwiftUI

/// The tokens an app signs in with, each to take back.
struct TokenRows: View {
    var tokens: [Token]
    var path: String
    var verb: String
    var message: String
    @Environment(AppModel.self) private var app

    var body: some View {
        ForEach(tokens) { token in
            RowText(
                token.name, "Made \(Format.dateTime(token.createdAt)) · \(token.lastUsedAt.map { "last used \(Format.dateTime($0))" } ?? "not used yet")"
            )
            .swipeActions { Button(verb, systemImage: "trash") { revoke(token) }.tint(.red) }
            .contextMenu { Button(verb, systemImage: "trash", role: .destructive) { revoke(token) } }
        }
    }

    private func revoke(_ token: Token) {
        Task {
            guard await Confirm.ask("\(verb) “\(token.name)”?", message, action: verb) else { return }
            await app.perform("\(token.name) can no longer sign in") {
                try await $0.post(path, ["action": "revoke-token", "id": .int(token.id)])
            }
        }
    }
}

/// Makes a token and shows it once.
struct NewTokenRows: View {
    struct Made: Decodable {
        var token: String
        var script: String?
    }
    var path: String
    var prompt: String
    var fallback: String
    @Binding var made: Made?
    @State private var name = ""
    @State private var isWorking = false
    @Environment(AppModel.self) private var app

    var body: some View {
        TextInput("Name", text: $name, prompt: prompt)
        Button("Make Token", systemImage: "key") {
            guard let api = app.api else { return }
            isWorking = true
            Task {
                defer { isWorking = false }
                do {
                    let name = name.trimmingCharacters(in: .whitespaces)
                    made = try await api.post(path, ["action": "create-token", "name": .string(name.isEmpty ? fallback : name)], as: Made.self)
                    self.name = ""
                    app.changed()
                } catch {
                    app.failed(error)
                }
            }
        }
        .unavailable(isWorking)
        if let made {
            Field("Your new token", note: "It won’t be shown again.") {
                Text(made.token).font(.footnote.monospaced()).textSelection(.enabled)
            }
            CopyButton(title: "Copy Token", text: made.token, done: "Token copied")
        }
    }
}

/// Numbered instructions.
struct Steps: View {
    var steps: [String]
    @Environment(\.palette) private var palette

    var body: some View {
        ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text("\(index + 1)").foregroundStyle(palette.tint).monospacedDigit()
                Text(LocalizedStringKey(step))
            }
            .accessibilityElement(children: .combine)
        }
    }
}

struct LightroomView: View {
    @State private var made: NewTokenRows.Made?
    @State private var file: SharedFile?
    @Environment(AppModel.self) private var app

    var body: some View {
        ResourceView("lightroom", as: LightroomData.self) { data in
            ThemedForm {
                Section {
                    Button("Share Plugin", systemImage: "square.and.arrow.up") {
                        Task {
                            guard let api = app.api else { return }
                            do {
                                file = SharedFile(url: try await api.download("lightroom/plugin.zip", as: "GalleryPublisher.zip"))
                            } catch {
                                app.failed(error)
                            }
                        }
                    }
                    Steps(steps: [
                        "Send the plugin to your computer, unzip it and move `GalleryPublisher.lrplugin` somewhere permanent, such as Documents.",
                        "In Lightroom Classic, choose File → Plug-in Manager, click Add and choose the folder.",
                    ])
                } header: {
                    Text("Install the Plugin")
                } footer: {
                    Text("Needs Lightroom Classic 6 or later.")
                }
                Section("Make a Token") {
                    NewTokenRows(path: "lightroom", prompt: "Lightroom on the MacBook", fallback: "Lightroom", made: $made)
                }
                if !data.tokens.isEmpty {
                    Section("Tokens") {
                        TokenRows(
                            tokens: data.tokens, path: "lightroom", verb: "Revoke",
                            message: "Anything using this token, such as Lightroom, stops being able to publish until you give it a new one.")
                    }
                }
                Section("Set Up the Publish Service") {
                    Steps(steps: [
                        "In the Library’s Publish Services panel, click Set Up next to Gallery.",
                        "Paste your token, click Test Connection, then Save.",
                        "Right-click Gallery, choose Create Album, drag photos in and click Publish.",
                    ])
                    Fact("Site address", data.origin)
                    CopyButton(title: "Copy Address", text: data.origin, done: "Address copied")
                }
                Section("How It Behaves") {
                    ForEach(
                        [
                            "Republishing an edited photo replaces it in place, keeping its link, tags and download count.",
                            "When only a photo’s keywords, caption or capture time changed, republishing doesn’t render or upload it again: the new details are read from the catalogue. The file people download keeps its old embedded details until the photo is next edited.",
                            "Removing a photo from the collection deletes it from the album.",
                            "Renaming the collection renames the album. Its web address stays the same.",
                            "Deleting the collection leaves the album here. Delete it from Galleries if you mean to.",
                            "Keywords become the album’s tags, as with any upload.",
                        ] + (app.has(.jobs) ? ["A linked job is marked delivered once its album is public and has photos in it."] : []), id: \.self
                    ) { Text($0).font(.subheadline) }
                }
            }
        }
        .navigationTitle("Lightroom Classic")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $file) { ShareSheet(items: [$0.url]) }
    }
}

struct DevicesView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        ResourceView("devices", as: DeviceList.self) { data in
            ThemedList {
                Section {
                    if let url = app.account?.url.absoluteString {
                        Fact("Address", url)
                        CopyButton(title: "Copy Address", text: url, done: "Address copied")
                    }
                } header: {
                    Text("Connect Another Device")
                } footer: {
                    Text("Open the app on it, enter this address and sign in.")
                }
                Section("Devices") {
                    ForEach(data.devices) { device in
                        HStack {
                            RowText(
                                device.name,
                                "Signed in \(Format.dateTime(device.createdAt)) · \(device.lastUsedAt.map { "last used \(Format.dateTime($0))" } ?? "not used yet")"
                            )
                            if device.current == true { Badge("This Device", .tint) }
                        }
                        .swipeActions { if device.current != true { Button("Sign Out", systemImage: "trash") { signOut(device) }.tint(.red) } }
                        .contextMenu {
                            if device.current != true { Button("Sign Out", systemImage: "trash", role: .destructive) { signOut(device) } }
                        }
                    }
                }
                if data.devices.contains(where: { $0.current != true }) {
                    Section {
                        Button("Sign Out Everywhere Else", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                            Task {
                                guard
                                    await Confirm.ask(
                                        "Sign Out Everywhere Else?", "The app on every other device loses access straight away.", action: "Sign Out")
                                else { return }
                                await app.perform("Signed out everywhere else") { try await $0.post("devices", ["action": "revoke-others"]) }
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("iPhone App")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func signOut(_ device: Token) {
        Task {
            guard
                await Confirm.ask(
                    "Sign Out “\(device.name)”?", "The app on it loses access straight away. Sign in again to use it.", action: "Sign Out")
            else { return }
            await app.perform("Signed out “\(device.name)”") { try await $0.post("devices", ["action": "revoke", "id": .int(device.id)]) }
        }
    }
}

struct WidgetsView: View {
    @State private var made: NewTokenRows.Made?
    @Environment(\.openURL) private var openURL

    var body: some View {
        ResourceView("widgets", as: WidgetsData.self) { data in
            ThemedForm {
                Section {
                    Steps(steps: [
                        "Touch and hold the Home Screen, tap Edit, then Add Widget.",
                        "Choose Gallery, swipe to the size you’d like and tap Add Widget.",
                        "For the Lock Screen, touch and hold it, tap Customise, then the widget area.",
                    ])
                } header: {
                    Text("This App’s Widgets")
                } footer: {
                    Text("Overview, Jobs, Money, Activity and To Do. They need nothing else.")
                }
                Section {
                    Button("Get Scriptable", systemImage: "arrow.up.forward.app") {
                        if let url = URL(string: "https://apps.apple.com/app/scriptable/id1405459188") { openURL(url) }
                    }
                    NewTokenRows(path: "widgets", prompt: "iPhone widgets", fallback: "iPhone widgets", made: $made)
                    if let script = made?.script {
                        CopyButton(title: "Copy Script With the Token", text: script, done: "Script copied")
                    }
                    CopyButton(title: "Copy Script Without a Token", text: data.script, done: "Script copied")
                } header: {
                    Text("With Scriptable")
                } footer: {
                    Text("The website’s other way, for a phone without this app. In Scriptable, tap +, paste the script, name it Gallery and run it once.")
                }
                if !data.tokens.isEmpty {
                    Section("Tokens") {
                        TokenRows(
                            tokens: data.tokens, path: "widgets", verb: "Revoke",
                            message: "Widgets using this token stop updating. Run the script in Scriptable to give them a new one.")
                    }
                }
                Section {
                    ForEach(["overview", "jobs", "money", "activity", "todo"], id: \.self) { kind in
                        HStack {
                            Text(kind == "todo" ? "To do" : kind.capitalized)
                            Spacer()
                            Text(kind).font(.footnote.monospaced()).foregroundStyle(.secondary)
                            CopyButton(title: "Copy \(kind)", text: kind, done: "Parameter copied").labelStyle(.iconOnly)
                        }
                    }
                } header: {
                    Text("Scriptable Parameters")
                } footer: {
                    Text("Add a theme’s name after it for its colours, such as “jobs paper”, with “-light” or “-dark” to keep one side.")
                }
            }
        }
        .navigationTitle("Widgets")
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct MCPView: View {
    @State private var made: NewTokenRows.Made?
    @State private var client = "claude"
    @Environment(\.palette) private var palette

    var body: some View {
        ResourceView("mcp", as: MCPData.self) { data in
            let setup = Self.setup(client, data.endpoint, made?.token ?? "gal_YOUR_TOKEN")
            ThemedForm {
                Section {
                    Text(data.endpoint).font(.footnote.monospaced()).textSelection(.enabled)
                    CopyButton(title: "Copy Address", text: data.endpoint, done: "Address copied")
                } header: {
                    Text("Server Address")
                } footer: {
                    Text("In Claude or ChatGPT, add a custom connector with this address. Connected apps can’t delete anything.")
                }
                Section("Apps That Take a Token") {
                    NewTokenRows(path: "mcp", prompt: "Which app, e.g. Claude Code", fallback: "MCP", made: $made)
                    Picker("App", selection: $client) {
                        Text("Claude Code").tag("claude")
                        Text("Codex").tag("codex")
                        Text("Other").tag("json")
                    }
                    .pickerStyle(.segmented)
                    Text(setup.intro).font(.subheadline)
                    Text(setup.code).font(.caption.monospaced()).textSelection(.enabled)
                    CopyButton(title: "Copy Setup", text: setup.code, done: "Setup copied")
                }
                Section("Connected Apps") {
                    if data.tokens.isEmpty { Text("No apps yet.").foregroundStyle(palette.muted) }
                    TokenRows(
                        tokens: data.tokens, path: "mcp", verb: "Disconnect",
                        message: "The app loses access straight away. Connect it again to use it.")
                }
                Section("What Apps Can Do") {
                    ForEach(data.tools) { tool in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(tool.title)
                                if tool.writes { Badge("Changes Things") }
                            }
                            Text(tool.description).font(.footnote).foregroundStyle(palette.muted)
                        }
                    }
                }
            }
        }
        .navigationTitle("MCP")
        .navigationBarTitleDisplayMode(.inline)
    }

    private static func setup(_ client: String, _ endpoint: String, _ token: String) -> (intro: String, code: String) {
        switch client {
        case "claude":
            (
                "Run this in a terminal.",
                "claude mcp add --transport http --scope user gallery \(endpoint) \\\n  --header \"Authorization: Bearer \(token)\""
            )
        case "codex":
            (
                "Add this to ~/.codex/config.toml and your shell profile.",
                "[mcp_servers.gallery]\nurl = \"\(endpoint)\"\nbearer_token_env_var = \"GALLERY_MCP_TOKEN\"\n\n# In ~/.zshrc or similar:\nexport GALLERY_MCP_TOKEN=\"\(token)\""
            )
        default:
            (
                "Add this to your app’s MCP config.",
                """
                {
                  "mcpServers": {
                    "gallery": {
                      "url": "\(endpoint)",
                      "headers": { "Authorization": "Bearer \(token)" }
                    }
                  }
                }
                """
            )
        }
    }
}

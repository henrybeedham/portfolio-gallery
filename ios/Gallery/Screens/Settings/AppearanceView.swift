import SwiftUI
import UniformTypeIdentifiers

struct AppearanceView: View {
    var body: some View {
        ResourceView("appearance", as: AppearanceData.self) { AppearanceForm(data: $0) }.navigationTitle("Appearance")
    }
}

private struct AppearanceForm: View {
    var data: AppearanceData
    /// Follows the sliders as they're dragged; each is saved when it's let go.
    @State private var look: Appearance
    @State private var file: SharedFile?
    @State private var editing: ThemeToEdit?
    @State private var importing: Importing?
    @State private var notes: [String] = []
    @State private var isWorking = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    private struct ThemeToEdit: Identifiable { var id: String }
    private enum Importing { case themes, fonts }

    init(data: AppearanceData) {
        self.data = data
        _look = State(initialValue: data.appearance)
    }

    private var siteTheme: String { data.themes.first { $0.id == data.appearance.theme }?.name ?? "default" }

    var body: some View {
        ThemedForm {
            Section("Colour Scheme") {
                Picker("Colour Scheme", selection: choice(\.scheme, "scheme")) {
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
                .pickerStyle(.segmented)
            }
            themes
            interface
            typography
            Section {
                ThemePickerRow(
                    title: "Theme", themes: data.themes, selection: choice(\.adminTheme, "adminTheme"),
                    scheme: look.adminScheme.isEmpty ? look.scheme : look.adminScheme, inherit: "Same as the site (\(siteTheme))")
                Picker("Colour Scheme", selection: choice(\.adminScheme, "adminScheme")) {
                    Text("Site").tag("")
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
            } header: {
                Text("Admin and This App")
            } footer: {
                Text("This app takes the admin’s colours and the site’s heading font.")
            }
        }
        .disabled(isWorking)
        .onChange(of: data.appearance) { look = data.appearance }
        .sheet(item: $file) { ShareSheet(items: [$0.url]) }
        .sheet(item: $editing) { ThemeEditorSheet(id: $0.id) }
        .fileImporter(
            isPresented: Binding { importing != nil } set: { if !$0 { importing = nil } },
            allowedContentTypes: importing == .fonts ? [.font, .data] : [.json], allowsMultipleSelection: true
        ) { [importing] result in
            if case .success(let urls) = result { bring(urls, importing == .fonts ? .fonts : .themes) }
        }
    }

    // MARK: Themes

    private var themes: some View {
        Section {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), spacing: 14)], spacing: 18) {
                ForEach(data.themes) { theme in
                    ThemeCard(theme: theme, scheme: look.scheme, isSelected: theme.id == look.theme)
                        .contentShape(.rect)
                        .onTapGesture { save("theme", .string(theme.id)) { $0.theme = theme.id } }
                        .contextMenu { actions(theme) }
                        .overlay(alignment: .bottomTrailing) {
                            Menu { actions(theme) } label: {
                                Image(systemName: "ellipsis").foregroundStyle(palette.muted).frame(width: 36, height: 30).contentShape(.rect)
                            }
                            .accessibilityLabel("More for \(theme.name)")
                        }
                }
            }
            .padding(.vertical, 8)
            .buttonStyle(.plain)
            Button("Create Theme", systemImage: "plus") { editing = ThemeToEdit(id: "new") }
            Button("Import Theme", systemImage: "square.and.arrow.down") { importing = .themes }
            ForEach(notes, id: \.self) { Notice($0, kind: .warning) }
            if data.hiddenBuiltIns > 0 {
                Button("Restore Built-in Themes (\(data.hiddenBuiltIns))", systemImage: "arrow.counterclockwise") {
                    send("Built-in themes restored", ["action": "restore-built-ins"])
                }
            }
        } header: {
            Text("Themes")
        }
    }

    @ViewBuilder private func actions(_ theme: ThemeSummary) -> some View {
        if theme.source != "built-in" { Button("Edit", systemImage: "pencil") { editing = ThemeToEdit(id: theme.id) } }
        Button("Duplicate", systemImage: "plus.square.on.square") { duplicate(theme) }
        Button("Export", systemImage: "square.and.arrow.up") {
            Task {
                guard let api = app.api else { return }
                do { file = SharedFile(url: try await api.download("themes/\(theme.id)/file", as: "\(theme.id).json")) } catch { app.failed(error) }
            }
        }
        Button(theme.source == "replaced" ? "Delete Your Version" : "Delete", systemImage: "trash", role: .destructive) { remove(theme) }
            .disabled(data.themes.count == 1 && theme.source != "replaced")
    }

    private func duplicate(_ theme: ThemeSummary) {
        struct Made: Decodable { var id: String }
        guard let api = app.api else { return }
        Task {
            do {
                let made = try await api.post("appearance", ["action": "duplicate-theme", "id": .string(theme.id)], as: Made.self)
                app.changed()
                editing = ThemeToEdit(id: made.id)
            } catch {
                app.failed(error)
            }
        }
    }

    private func remove(_ theme: ThemeSummary) {
        var message =
            switch theme.source {
            case "replaced": "Your version is deleted and the built-in theme with the same name comes back."
            case "built-in": "It’s removed from every picker. Restore Built-in Themes brings it back."
            default: "This can’t be undone; export it first to keep a copy."
            }
        if let uses = data.inUse[theme.id], theme.source != "replaced" {
            message += " It’s used for \(uses), which will go back to the default theme."
        }
        Task {
            guard await Confirm.ask("Delete “\(theme.name)”?", message, action: "Delete Theme") else { return }
            send("Deleted \(theme.name)", ["action": "delete-theme", "id": .string(theme.id)])
        }
    }

    // MARK: Interface

    private var interface: some View {
        Section("Interface") {
            slider("Contrast", \.contrast, "contrast", 50...150, 5) { "\(Int($0))%" }
            slider("Corner rounding", \.radius, "radius", 0...16, 1) { "\(Int($0)) px" }
            slider("Glass opacity", \.glass, "glass", 0...100, 5) { "\(Int($0))%" }
            slider("Space between photos", \.photoGap, "photoGap", 0...40, 1) { "\(Int($0)) px" }
            HStack(spacing: look.photoGap / 2) {
                ForEach(0..<6, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: min(look.radius, 11)).fill(palette.color("placeholder")).frame(height: 38)
                }
            }
            .accessibilityHidden(true)
            Picker("Text Size", selection: Binding { Int(look.textSize) } set: { size in save("textSize", .int(size)) { $0.textSize = Double(size) } }) {
                ForEach(14...18, id: \.self) { Text("\($0) px\($0 == 15 ? " (default)" : "")").tag($0) }
            }
            Picker("Page Margins", selection: choice(\.density, "density")) {
                Text("Compact").tag("compact")
                Text("Comfortable").tag("comfortable")
                Text("Spacious").tag("spacious")
            }
        }
    }

    private func slider(
        _ label: String, _ key: WritableKeyPath<Appearance, Double>, _ name: String, _ range: ClosedRange<Double>, _ step: Double,
        _ format: @escaping (Double) -> String
    ) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            LabeledContent(label) { Text(format(look[keyPath: key])).monospacedDigit() }.accessibilityHidden(true)
            Slider(value: Binding { look[keyPath: key] } set: { look[keyPath: key] = $0 }, in: range, step: step) { isDragging in
                let value = look[keyPath: key]
                if !isDragging, value != data.appearance[keyPath: key] { save(name, .int(Int(value))) { $0[keyPath: key] = value } }
            }
            .accessibilityLabel(label)
            .accessibilityValue(format(look[keyPath: key]))
        }
    }

    // MARK: Fonts

    private var typography: some View {
        Section {
            fontPicker("Headings", \.headingFont, "headingFont")
            fontPicker("Text", \.bodyFont, "bodyFont")
            VStack(alignment: .leading, spacing: 8) {
                Text("Light, stillness and the moments in between").font(.heading(24))
                Text("Documentary and portrait photography for people, places and the quiet stories worth keeping.")
                    .font(.subheadline).foregroundStyle(palette.muted)
            }
            .padding(.vertical, 6)
            ForEach(data.fonts.filter { $0.source == "uploaded" }) { font in
                HStack {
                    RowText(font.name, font.files.map { "\($0.weight)\($0.style == "italic" ? " italic" : "") \($0.format)" }.joined(separator: " · "))
                    Menu("\(font.name)", systemImage: "ellipsis") {
                        Picker("Kind", selection: Binding { font.category } set: { category in
                            Task { await app.perform { try await $0.post("fonts/\(font.id)", ["category": .string(category)]) } }
                        }) {
                            Text("Serif").tag("serif")
                            Text("Sans serif").tag("sans")
                        }
                        Button("Delete", systemImage: "trash", role: .destructive) { remove(font) }
                    }
                    .labelStyle(.iconOnly)
                }
            }
            Button("Upload Font", systemImage: "square.and.arrow.down") { importing = .fonts }
        } header: {
            Text("Typography")
        } footer: {
            Text(app.has(.invoices) ? "Invoices need a .woff, .ttf or .otf file of a family." : "WOFF2, WOFF, TTF or OTF files.")
        }
    }

    private func fontPicker(_ label: String, _ key: WritableKeyPath<Appearance, String>, _ name: String) -> some View {
        Picker(label, selection: choice(key, name)) {
            let builtIn = data.fonts.filter { $0.source == "built-in" }
            Section("Serif") { ForEach(builtIn.filter { $0.category == "serif" }) { Text($0.name).tag($0.id) } }
            Section("Sans serif") { ForEach(builtIn.filter { $0.category == "sans" }) { Text($0.name).tag($0.id) } }
            let uploaded = data.fonts.filter { $0.source == "uploaded" }
            if !uploaded.isEmpty { Section("Uploaded") { ForEach(uploaded) { Text($0.name).tag($0.id) } } }
        }
        .pickerStyle(.navigationLink)
    }

    private func remove(_ font: FontSummary) {
        Task {
            let isUsed = data.appearance.headingFont == font.id || data.appearance.bodyFont == font.id
            guard
                await Confirm.ask(
                    "Delete “\(font.name)”?",
                    isUsed ? "It’s in use, so the default font comes back where it was used." : "Its files are deleted from the server.",
                    action: "Delete Font")
            else { return }
            await app.perform("Deleted \(font.name)") { try await $0.delete("fonts/\(font.id)") }
        }
    }

    // MARK: Saving

    private func choice(_ key: WritableKeyPath<Appearance, String>, _ name: String) -> Binding<String> {
        Binding { look[keyPath: key] } set: { value in save(name, .string(value)) { $0[keyPath: key] = value } }
    }

    private func save(_ name: String, _ value: JSONValue, _ apply: (inout Appearance) -> Void) {
        apply(&look)
        Task {
            let saved = await app.perform("Appearance saved") {
                try await $0.post("appearance", ["action": "settings", "patch": .object([name: value])])
            }
            if !saved { look = data.appearance }
        }
    }

    private func send(_ done: String, _ body: JSONValue) {
        isWorking = true
        Task {
            await app.perform(done) { try await $0.post("appearance", body) }
            isWorking = false
        }
    }

    private struct Imported: Decodable {
        struct Saved: Decodable {
            var id: String?
            var family: String?
            var file: String?
            var warnings: [String]?
        }
        struct Failed: Decodable {
            var file: String
            var error: String
        }
        var saved: [Saved]
        var failed: [Failed]
    }

    private func bring(_ urls: [URL], _ kind: Importing) {
        guard let api = app.api else { return }
        isWorking = true
        notes = []
        Task {
            defer { isWorking = false }
            do {
                let name = kind == .fonts ? "fonts" : "themes"
                var form = MultipartForm()
                for url in urls {
                    let mayRead = url.startAccessingSecurityScopedResource()
                    defer { if mayRead { url.stopAccessingSecurityScopedResource() } }
                    form.add(name, file: try Data(contentsOf: url), named: url.lastPathComponent)
                }
                let result: Imported = try API.decode(try await api.data("POST", name, body: .form(form)))
                notes =
                    result.failed.map { "\($0.file): \($0.error)" }
                    + result.saved.flatMap { saved in (saved.warnings ?? []).map { "\(saved.file ?? ""): \($0)" } }
                if result.saved.isEmpty { return Toast.show("Nothing was added", isError: true) }
                app.changed()
                Toast.show("Added \(Set(result.saved.compactMap { $0.family ?? $0.id }).sorted().joined(separator: ", "))")
            } catch {
                app.failed(error)
            }
        }
    }
}

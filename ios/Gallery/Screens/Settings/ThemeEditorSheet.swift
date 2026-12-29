import SwiftUI

struct ThemeEditorSheet: View {
    var id: String
    var body: some View {
        NavigationStack {
            ResourceView("themes/\(id)", as: ThemeEditorData.self) { ThemeEditor(data: $0) }
                .navigationBarTitleDisplayMode(.inline)
        }
        .presentationSizing(.page)
    }
}

private struct ThemeEditor: View {
    var data: ThemeEditorData
    @State private var draft: ThemeDraft
    @State private var side: Side
    @State private var isSaving = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var width

    init(data: ThemeEditorData) {
        self.data = data
        _draft = State(initialValue: data.draft)
        _side = State(initialValue: data.draft.light == nil ? .dark : .light)
    }

    private var colors: [String: String] { ThemeColors.resolve(draft.source(side), side) }

    var body: some View {
        HStack(spacing: 0) {
            form
            if width == .regular {
                Divider()
                ScrollView { ThemePreview(colors: colors, photos: data.photos).padding(20) }.frame(maxWidth: 380)
            }
        }
        .background(palette.background)
        .navigationTitle(draft.name.isEmpty ? "New Theme" : draft.name)
        .interactiveDismissDisabled(draft != data.draft)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Cancel", role: .cancel) {
                    Task {
                        if draft != data.draft,
                            !(await Confirm.ask("Leave Without Saving?", "Your changes to this theme will be lost.", action: "Leave"))
                        {
                            return
                        }
                        dismiss()
                    }
                }
            }
            ToolbarItem(placement: .confirmationAction) {
                SaveButton(isWorking: isSaving, action: save).disabled(draft.name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }

    private var form: some View {
        ThemedForm {
            if data.builtIn {
                Section {
                    Notice("This is a built-in theme. Saving replaces it here until you delete your version, which brings the original back.")
                }
            }
            if width == .compact {
                Section { ThemePreview(colors: colors, photos: data.photos).listRowInsets(EdgeInsets()) }
            }
            Section {
                TextInput("Name", text: $draft.name, prompt: "Harbour")
                TextInput("Description (optional)", text: $draft.description)
            }
            Section {
                Picker("Side", selection: $side) {
                    Text(draft.light == nil ? "Light (generated)" : "Light").tag(Side.light)
                    Text(draft.dark == nil ? "Dark (generated)" : "Dark").tag(Side.dark)
                }
                .pickerStyle(.segmented)
                if draft[side] != nil {
                    seed("Background", \.bg)
                    seed("Text", \.text)
                    seed("Accent", \.accent)
                    if draft[side.other] != nil {
                        Button("Generate This Side From the \(side.other.rawValue.capitalized) Side") { draft[side] = nil }
                    }
                } else {
                    Text("Generated from the \(side.other.rawValue) side.").foregroundStyle(palette.muted)
                    Button("Design This Side", systemImage: "paintbrush") { draft[side] = draft.source(side) }
                }
            } header: {
                Text("Colours")
            }
            Section("Contrast") { ForEach(checks, id: \.label, content: row) }
            if draft[side] != nil { advanced }
        }
    }

    private func seed(_ label: String, _ key: WritableKeyPath<Seeds, String>) -> some View {
        ColorRow(label: label, value: draft[side]?.seeds[keyPath: key] ?? "", fallback: "") { draft[side]?.seeds[keyPath: key] = $0 }
    }

    // MARK: Every colour

    private var advanced: some View {
        Section {
            let set = draft[side]?.colors ?? [:]
            let derived = ThemeColors.derive(draft.source(side).seeds, side)
            DisclosureGroup {
                if !set.isEmpty { Button("Reset All to the Seeds", systemImage: "arrow.counterclockwise") { draft[side]?.colors = [:] } }
                ForEach(ThemeColors.groups, id: \.label) { group in
                    Text(group.label).font(.footnote).foregroundStyle(palette.muted).listRowSeparator(.hidden, edges: .bottom)
                    ForEach(group.tokens, id: \.key) { token in
                        ColorRow(label: token.label, value: set[token.key] ?? "", fallback: derived[token.key] ?? "", canReset: true) {
                            draft[side]?.colors[token.key] = $0.isEmpty ? nil : $0
                        }
                    }
                }
            } label: {
                LabeledContent("Advanced", value: set.isEmpty ? "" : "\(set.count) set by hand")
            }
        }
    }

    // MARK: Contrast

    private struct Check {
        var label: String
        var ratio: Double
        /// 4.5 for text, 3 for large text and lines.
        var minimum: Double
    }

    private var checks: [Check] {
        let c = colors
        let pairs: [(String, String?, String?, Double)] = [
            ("Text on page", c["text"], c["bg"], 4.5), ("Muted text", c["text-muted"], c["bg"], 4.5),
            ("Highlight on page", c["highlight"] ?? c["text"], c["bg"], 3), ("Text on selected", c["accent-text"], c["accent"], 4.5),
        ]
        return pairs.compactMap { label, fg, bg, minimum in
            guard let fg = fg.flatMap({ RGBA($0) }), let bg = bg.flatMap({ RGBA($0) }) else { return nil }
            let page = c["bg"].flatMap { RGBA($0) } ?? bg
            let solid = bg.flattened(on: page)
            return Check(label: label, ratio: fg.flattened(on: solid).contrast(with: solid), minimum: minimum)
        }
    }

    private func row(_ check: Check) -> some View {
        let isFine = check.ratio >= check.minimum
        return LabeledContent {
            Text(String(format: "%.1f:1", check.ratio)).monospacedDigit()
        } label: {
            Label {
                Text(check.label)
            } icon: {
                Image(systemName: isFine ? "checkmark" : "exclamationmark.triangle").foregroundStyle(isFine ? palette.success : palette.warning)
            }
        }
        .accessibilityValue(isFine ? "Clear enough" : "Hard to read")
    }

    private func save() {
        struct Saved: Decodable { var warnings: [String] }
        guard let api = app.api else { return }
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                let saved = try await api.post(
                    "appearance", ["action": "save-theme", "id": .optional(data.id), "draft": draft.body], as: Saved.self)
                app.changed()
                Toast.show(saved.warnings.isEmpty ? "Saved \(draft.name)" : saved.warnings.joined(separator: " "))
                dismiss()
            } catch {
                app.failed(error)
            }
        }
    }
}

extension RGBA {
    /// What's seen when this is drawn over a solid colour.
    func flattened(on under: RGBA) -> RGBA {
        RGBA(r: r * a + under.r * (1 - a), g: g * a + under.g * (1 - a), b: b * a + under.b * (1 - a))
    }
}

/// A colour to pick or type. The picker keeps a see-through colour as see-through as it was.
private struct ColorRow: View {
    var label: String
    var value: String
    var fallback: String
    var canReset = false
    var change: (String) -> Void
    @State private var text: String
    @Environment(\.palette) private var palette

    init(label: String, value: String, fallback: String, canReset: Bool = false, change: @escaping (String) -> Void) {
        self.label = label
        self.value = value
        self.fallback = fallback
        self.canReset = canReset
        self.change = change
        _text = State(initialValue: value)
    }

    private var isValid: Bool { text.isEmpty || RGBA(text) != nil }

    var body: some View {
        HStack(spacing: 12) {
            ColorPicker(
                label, selection: Binding { Color(css: value.isEmpty ? fallback : value) } set: { change(css($0)) }, supportsOpacity: canReset
            )
            .labelsHidden()
            Text(label)
            Spacer(minLength: 8)
            TextField(fallback, text: $text)
                .font(.footnote.monospaced())
                .multilineTextAlignment(.trailing)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .foregroundStyle(isValid ? palette.muted : palette.danger)
                .onSubmit(commit)
                .accessibilityLabel("\(label) as a code")
            if canReset, !value.isEmpty { ClearButton(label: "Use the derived \(label.lowercased())") { change("") } }
        }
        .onChange(of: value) { if RGBA(text) != RGBA(value) || value.isEmpty { text = value } }
        .onChange(of: text) { if RGBA(text) != nil { commit() } }
    }

    private func commit() {
        let typed = text.trimmingCharacters(in: .whitespaces)
        guard typed != value, RGBA(typed) != nil || (typed.isEmpty && canReset) else { return }
        change(typed)
    }

    private func css(_ color: Color) -> String {
        var (r, g, b, a): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
        UIColor(color).getRed(&r, green: &g, blue: &b, alpha: &a)
        return RGBA(r: (r * 255).clamped(0, 255), g: (g * 255).clamped(0, 255), b: (b * 255).clamped(0, 255), a: (a * 100).rounded() / 100).css
    }
}

/// A little of the public site in the colours being chosen.
private struct ThemePreview: View {
    var colors: [String: String]
    var photos: [ImageRef]
    @Environment(AppModel.self) private var app

    private func color(_ key: String) -> Color { Color(css: colors[key] ?? colors["text"] ?? "#000000") }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text(app.session?.title ?? "").font(.heading(17, relativeTo: .headline)).lineLimit(1)
                Spacer()
                Text("Galleries   About").font(.caption2).foregroundStyle(color("text-muted"))
            }
            Rectangle().fill(color("border")).frame(height: 1)
            VStack(alignment: .leading, spacing: 8) {
                Text("Light, stillness and the moments in between").font(.heading(26))
                Text("A private gallery of 248 photographs, ready to download in full resolution.")
                    .font(.footnote).foregroundStyle(color("text-muted"))
                HStack {
                    Text("View Gallery").foregroundStyle(color("bg")).padding(.horizontal, 12).padding(.vertical, 7)
                        .background(Color(css: colors["highlight"] ?? colors["text"] ?? "#000000"), in: .capsule)
                    Text("Download All").padding(.horizontal, 12).padding(.vertical, 7)
                        .overlay { Capsule().strokeBorder(color("border-strong")) }
                }
                .font(.caption)
            }
            HStack(spacing: 4) {
                ForEach(0..<3, id: \.self) { index in
                    color("placeholder").aspectRatio(1, contentMode: .fit)
                        .overlay { if photos.indices.contains(index) { PhotoImage(image: photos[index], size: .thumb) } }
                        .clipped()
                }
            }
            HStack(spacing: 6) {
                chip("Ceremony", color("accent-text"), color("accent"))
                chip("Overdue", color("danger"), color("danger-soft"))
                chip("Expires soon", color("warning"), color("warning-soft"))
                chip("Paid", color("success"), color("success-soft"))
            }
        }
        .foregroundStyle(color("text"))
        .padding(18)
        .background(color("bg"))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Preview of the theme")
    }

    private func chip(_ text: String, _ front: Color, _ back: Color) -> some View {
        Text(text).font(.caption2).lineLimit(1).foregroundStyle(front).padding(.horizontal, 7).padding(.vertical, 4).background(back, in: .rect(cornerRadius: 6))
    }
}

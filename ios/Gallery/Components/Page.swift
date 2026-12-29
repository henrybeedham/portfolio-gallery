import SwiftUI

/// One page of the site's data: the copy kept on the phone straight away, then the site's own.
@MainActor @Observable
final class Resource<Value: Decodable & Sendable> {
    private(set) var value: Value?
    private(set) var error: Error?
    /// When what's showing is the kept copy, because the site couldn't be reached.
    private(set) var offlineSince: Date?
    private var path: String?

    func load(_ path: String, app: AppModel) async {
        guard let api = app.api else { return }
        if self.path != path {
            self.path = path
            value = nil
            offlineSince = nil
        }
        error = nil
        let kept = value == nil ? OfflineStore.shared.load(path) : nil
        if let kept, let old = try? API.decode(kept.data) as Value { value = old }
        do {
            let data = try await api.data("GET", path)
            let new: Value = try API.decode(data)
            guard self.path == path else { return }
            OfflineStore.shared.save(data, for: path)
            value = new
            offlineSince = nil
        } catch is CancellationError {
        } catch {
            guard self.path == path else { return }
            if error as? APIError == .signedOut { return app.signedOut() }
            if error as? APIError == .unreachable, value != nil {
                offlineSince = offlineSince ?? kept?.date ?? OfflineStore.shared.load(path)?.date ?? .now
                return
            }
            // It's gone, or changed shape: the old copy would only mislead.
            if value == nil || (error as? APIError) != .unreachable { value = nil }
            self.error = error
        }
    }
}

/// Loads a page of the site and shows it, again whenever something in the app changes it.
struct ResourceView<Value: Decodable & Sendable, Content: View>: View {
    var path: String
    @ViewBuilder var content: (Value) -> Content
    @State private var resource = Resource<Value>()
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    init(_ path: String, as type: Value.Type = Value.self, @ViewBuilder content: @escaping (Value) -> Content) {
        self.path = path
        self.content = content
    }

    var body: some View {
        Group {
            if let value = resource.value {
                content(value)
                    .safeAreaInset(edge: .top, spacing: 0) {
                        if let date = resource.offlineSince { OfflineBar(date: date) }
                    }
            } else if let error = resource.error {
                ContentUnavailableView {
                    Label(
                        error as? APIError == .unreachable ? "Can’t Reach the Site" : "Couldn’t Open This",
                        systemImage: error as? APIError == .unreachable ? "wifi.slash" : "exclamationmark.triangle")
                } description: {
                    Text(error.localizedDescription)
                } actions: {
                    Button("Try Again") { Task { await resource.load(path, app: app) } }.buttonStyle(.glass)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(palette.background)
        .refreshable { await resource.load(path, app: app) }
        .task(id: Key(path: path, revision: app.revision)) { await resource.load(path, app: app) }
    }

    private struct Key: Hashable {
        var path: String
        var revision: Int
    }
}

private struct OfflineBar: View {
    var date: Date
    @Environment(\.palette) private var palette

    var body: some View {
        Label("Offline. Last updated \(Format.ago(date)).", systemImage: "wifi.slash")
            .font(.footnote)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .glassEffect(.regular, in: .capsule)
            .padding(.vertical, 6)
            .foregroundStyle(palette.text)
    }
}

// MARK: Lists in the site's colours

/// A grouped list on the theme's page colour, with its rows on the theme's card colour.
struct ThemedList<Content: View>: View {
    @ViewBuilder var content: Content
    @Environment(\.palette) private var palette

    var body: some View {
        List {
            Group { content }
                .listRowBackground(palette.card)
                .listRowSeparatorTint(palette.border)
        }
        .listStyle(.insetGrouped)
        .listSectionSpacing(24)
        .themed()
    }
}

struct ThemedForm<Content: View>: View {
    @ViewBuilder var content: Content
    @Environment(\.palette) private var palette

    var body: some View {
        Form {
            Group { content }
                .listRowBackground(palette.card)
                .listRowSeparatorTint(palette.border)
        }
        .formStyle(.grouped)
        .listSectionSpacing(24)
        .scrollDismissesKeyboard(.interactively)
        .themed()
    }
}

extension View {
    func themed() -> some View { modifier(Themed()) }
}

private struct Themed: ViewModifier {
    @Environment(\.palette) private var palette
    func body(content: Content) -> some View {
        content
            .scrollContentBackground(.hidden)
            .background(palette.background)
    }
}

/// A sheet with a form in it: Cancel, a title and the one thing it does.
struct SheetForm<Content: View>: View {
    var title: String
    var action: String
    var isWorking = false
    var canSave = true
    /// Asks before throwing away what's been filled in.
    var hasChanges = false
    var save: () -> Void
    @ViewBuilder var content: Content
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ThemedForm { content }
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .disabled(isWorking)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel", role: .cancel) {
                            Task {
                                if hasChanges, !(await Confirm.ask("Discard Changes?", "What you’ve filled in won’t be saved.", action: "Discard")) {
                                    return
                                }
                                dismiss()
                            }
                        }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        SaveButton(title: action, isWorking: isWorking, action: save).disabled(!canSave)
                    }
                }
        }
        .interactiveDismissDisabled(hasChanges || isWorking)
    }
}

struct SaveButton: View {
    var title = "Save"
    var isWorking = false
    var action: () -> Void
    @Environment(\.palette) private var palette
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Button(action: action) {
            if isWorking {
                ProgressView().tint(palette.onTint)
            } else {
                Text(title).foregroundStyle(isEnabled ? palette.onTint : palette.subtle)
            }
        }
        .buttonStyle(.glassProminent)
        .disabled(isWorking)
    }
}

/// A field with its name above it, and what's wrong with it below.
struct Field<Content: View>: View {
    var label: String
    var note: String?
    var error: String?
    @ViewBuilder var content: Content
    @Environment(\.palette) private var palette

    init(_ label: String, note: String? = nil, error: String? = nil, @ViewBuilder content: () -> Content) {
        self.label = label
        self.note = note
        self.error = error
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption).foregroundStyle(palette.muted).accessibilityHidden(true)
            content.accessibilityLabel(label)
            if let error {
                Text(error).font(.footnote).foregroundStyle(palette.danger)
            } else if let note {
                Text(LocalizedStringKey(note)).font(.footnote).foregroundStyle(palette.muted)
            }
        }
        .padding(.vertical, 2)
    }
}

/// Plain text entry, one line or several.
struct TextInput: View {
    var label: String
    @Binding var text: String
    var prompt = ""
    var note: String?
    var error: String?
    var lines: ClosedRange<Int>?

    init(_ label: String, text: Binding<String>, prompt: String = "", note: String? = nil, error: String? = nil, lines: ClosedRange<Int>? = nil) {
        self.label = label
        _text = text
        self.prompt = prompt
        self.note = note
        self.error = error
        self.lines = lines
    }

    var body: some View {
        Field(label, note: note, error: error) {
            if let lines {
                TextField(prompt, text: $text, axis: .vertical).lineLimit(lines)
            } else {
                TextField(prompt, text: $text)
            }
        }
    }
}

/// A day that can be left out, kept as `YYYY-MM-DD` with '' for none.
struct DayField: View {
    var label: String
    @Binding var day: String
    var optional = true
    var suggestion: String?

    init(_ label: String, day: Binding<String>, optional: Bool = true, suggestion: String? = nil) {
        self.label = label
        _day = day
        self.optional = optional
        self.suggestion = suggestion
    }

    var body: some View {
        HStack {
            Text(label)
            Spacer()
            if day.isEmpty {
                Button("Add Date") { day = suggestion ?? Format.today() }
            } else {
                DatePicker(
                    label,
                    selection: Binding { Format.localDate(day) ?? .now } set: { day = Format.isoDay($0) },
                    displayedComponents: .date
                )
                .labelsHidden()
                if optional { ClearButton(label: "Clear \(label)") { day = "" } }
            }
        }
        .environment(\.locale, Format.locale)
    }
}

/// A time of day that can be left out, kept as `HH:mm` with '' for none.
struct TimeField: View {
    var label: String
    @Binding var time: String
    var suggestion: String

    init(_ label: String, time: Binding<String>, suggestion: String) {
        self.label = label
        _time = time
        self.suggestion = suggestion
    }

    var body: some View {
        HStack {
            Text(label)
            Spacer()
            if time.isEmpty {
                Button("Add Time") { time = suggestion }
            } else {
                DatePicker(
                    label,
                    selection: Binding { Format.localTime(time) } set: { time = Format.clock(from: $0) },
                    displayedComponents: .hourAndMinute
                )
                .labelsHidden()
                ClearButton(label: "Clear \(label)") { time = "" }
            }
        }
        .environment(\.locale, Format.locale)
    }
}

struct ClearButton: View {
    var label: String
    var action: () -> Void
    @Environment(\.palette) private var palette
    var body: some View {
        Button(label, systemImage: "xmark.circle.fill", action: action)
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .foregroundStyle(palette.subtle)
            .frame(minWidth: 32, minHeight: 32)
            .contentShape(.rect)
    }
}

extension Format {
    /// A day at noon on this phone, for a date picker.
    static func localDate(_ day: String) -> Date? {
        let parts = day.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
    static func localTime(_ time: String) -> Date {
        let parts = time.split(separator: ":").compactMap { Int($0) }
        return Calendar.current.date(bySettingHour: parts.first ?? 12, minute: parts.count > 1 ? parts[1] : 0, second: 0, of: .now) ?? .now
    }
    static func clock(from date: Date) -> String {
        let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
    }
}

/// Copies something and says so.
struct CopyButton: View {
    var title: String
    var text: String
    var done = "Copied"

    var body: some View {
        Button(title, systemImage: "doc.on.doc") {
            UIPasteboard.general.string = text
            Toast.show(done)
        }
    }
}

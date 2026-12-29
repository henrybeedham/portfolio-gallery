import SwiftUI

/// An album's details, for a new one or one that's there.
struct AlbumFormSheet: View {
    private let id: Int?
    private let jobId: Int?
    private let jobTitle: String?
    private let hasPassword: Bool
    private let origin: String
    private let themes: [ThemeSummary]
    private let siteTheme: String
    private let siteScheme: String
    private let start: AlbumForm
    @State private var form: AlbumForm
    @State private var password = ""
    /// A new album's address follows its title until it's written by hand.
    @State private var slugIsOwn: Bool
    @State private var problem: APIError?
    @State private var isSaving = false
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss

    init(new data: NewAlbum) {
        id = nil
        jobId = data.job?.id
        jobTitle = data.job?.title
        hasPassword = false
        (origin, themes, siteTheme, siteScheme) = (data.origin, data.themes, data.siteTheme, data.siteScheme)
        start = data.defaults
        _form = State(initialValue: data.defaults)
        _slugIsOwn = State(initialValue: !data.defaults.slug.isEmpty)
    }

    init(editing data: AlbumDetail) {
        id = data.album.id
        (jobId, jobTitle) = (nil, nil)
        hasPassword = data.album.hasPassword
        (origin, themes, siteTheme, siteScheme) = (data.origin, data.themes, data.siteTheme, data.siteScheme)
        start = data.form
        _form = State(initialValue: data.form)
        _slugIsOwn = State(initialValue: true)
    }

    private var slug: String { Format.slug(slugIsOwn ? form.slug : form.title) }

    var body: some View {
        SheetForm(
            title: id == nil ? "New Album" : "Edit Album", action: id == nil ? "Create" : "Save", isWorking: isSaving,
            canSave: !form.title.trimmingCharacters(in: .whitespaces).isEmpty, hasChanges: form != start || !password.isEmpty, save: save
        ) {
            if let jobTitle {
                Section { Label("For the job “\(jobTitle)”", systemImage: "briefcase") }
            }
            if let problem, problem.field == nil { Section { Notice(problem.localizedDescription, kind: .danger) } }
            Section("Album Information") {
                TextInput("Title", text: $form.title, prompt: "e.g. Emma & James — Wedding", error: error("title"))
                Field("Address", note: "\(origin)/\(slug.isEmpty ? "…" : slug)", error: error("slug")) {
                    TextField(
                        "emma-and-james",
                        text: Binding { slugIsOwn ? form.slug : slug } set: {
                            slugIsOwn = true
                            form.slug = $0
                        }
                    )
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                }
                TextInput("Description", text: $form.description, prompt: "Markdown supported", lines: 3...10)
                if id != nil { DayField("Album Date", day: $form.albumDate) }
            }
            Section("Visibility") {
                Toggle("Public", isOn: $form.isPublic)
                Toggle("Show on Homepage", isOn: $form.showOnHome)
            }
            Section("Access") {
                Toggle("Password Protection", isOn: $form.passwordEnabled)
                if form.passwordEnabled {
                    Field(hasPassword ? "Change password" : "Password", error: error("password")) {
                        TextField(hasPassword ? "Leave blank to keep the current password" : "Choose a password", text: $password)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    }
                }
                if id != nil { expiry }
            }
            Section("Appearance") {
                ThemePickerRow(
                    title: "Theme", themes: themes, selection: $form.theme, scheme: form.scheme.isEmpty ? siteScheme : form.scheme,
                    inherit: "Site (\(themes.first { $0.id == siteTheme }?.name ?? "default"))")
                Picker("Colour Scheme", selection: $form.scheme) {
                    Text("Site (\(siteScheme.capitalized))").tag("")
                    ForEach(["system", "light", "dark"], id: \.self) { Text($0.capitalized).tag($0) }
                }
                Picker("Gallery Layout", selection: $form.layout) {
                    Label("Grid", systemImage: "square.grid.2x2").tag("grid")
                    Label("Masonry", systemImage: "rectangle.3.group").tag("masonry")
                }
                Picker("Default Photo Order", selection: $form.sortOrder) {
                    ForEach(["oldest", "newest", "random"], id: \.self) { Text($0.capitalized).tag($0) }
                }
                Toggle("Start Sections Collapsed", isOn: $form.sectionsCollapsed)
            }
        }
    }

    @ViewBuilder private var expiry: some View {
        HStack {
            Text("Expires")
            Spacer()
            if let date = Format.instant(form.expiresAt) {
                DatePicker("Expires", selection: Binding { date } set: { form.expiresAt = Format.iso($0) }).labelsHidden()
                ClearButton(label: "Clear Expiry") { form.expiresAt = "" }
            } else {
                Button("Add Date") {
                    form.expiresAt = Format.iso(Calendar.current.date(byAdding: .day, value: 30, to: .now) ?? .now)
                }
            }
        }
        .environment(\.locale, Format.locale)
    }

    private func error(_ field: String) -> String? { problem?.field == field ? problem?.localizedDescription : nil }

    private func save() {
        guard let api = app.api else { return }
        isSaving = true
        problem = nil
        var sent = form
        sent.slug = slug
        Task {
            defer { isSaving = false }
            do {
                if let id {
                    try await api.put("albums/\(id)", sent.body(password: password))
                    app.changed()
                    Toast.show("Album saved")
                    dismiss()
                } else {
                    let made = try await api.post(
                        "albums\(jobId.map { "?job=\($0)" } ?? "")", sent.body(password: password), as: Created.self)
                    app.changed()
                    dismiss()
                    if let id = made.id { router.open(.album(id)) }
                }
            } catch {
                problem = error as? APIError
                if problem?.field == nil { app.failed(error) }
            }
        }
    }
}

/// What the site answers when it's made something.
struct Created: Decodable {
    var id: Int?
}

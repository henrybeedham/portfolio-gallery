import SwiftUI
import UniformTypeIdentifiers

// MARK: Storage

struct StorageView: View {
    var body: some View {
        ResourceView("storage", as: StorageData.self) { StorageForm(data: $0) }.navigationTitle("Storage")
    }
}

private struct StorageForm: View {
    var data: StorageData
    @State private var config: StorageData.Config
    @State private var secret = ""
    @State private var token = ""
    @State private var result: (ok: Bool, message: String)?
    @State private var working: String?
    @State private var task: SiteTask?
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    private struct Service {
        var id: String
        var name: String
        var endpoint: String
        var region: String
        var pathStyle: Bool
        var keys: String
    }
    private static let services: [Service] = [
        .init(
            id: "aws", name: "Amazon S3", endpoint: "https://s3.eu-west-2.amazonaws.com", region: "eu-west-2", pathStyle: false,
            keys: "Create an IAM user with access to just this bucket, then an access key for it."),
        .init(
            id: "r2", name: "Cloudflare R2", endpoint: "https://<account id>.r2.cloudflarestorage.com", region: "auto", pathStyle: true,
            keys: "R2 → Manage API tokens → Create API token, with Object Read & Write on this bucket."),
        .init(
            id: "b2", name: "Backblaze B2", endpoint: "https://s3.eu-central-003.backblazeb2.com", region: "eu-central-003", pathStyle: true,
            keys: "App Keys → Add a New Application Key, limited to this bucket. The endpoint is on the bucket’s page."),
        .init(
            id: "wasabi", name: "Wasabi", endpoint: "https://s3.eu-west-1.wasabisys.com", region: "eu-west-1", pathStyle: true,
            keys: "Access Keys → Create New Access Key."),
        .init(
            id: "other", name: "Other S3-compatible", endpoint: "https://s3.example.com", region: "us-east-1", pathStyle: true,
            keys: "Keys need read, write, list and delete on this bucket."),
    ]

    init(data: StorageData) {
        self.data = data
        _config = State(initialValue: data.current)
        _task = State(initialValue: data.job)
    }

    private var service: Service { Self.services.first { $0.id == config.preset } ?? Self.services[0] }
    private var isBusy: Bool { working != nil || task?.isRunning == true }
    private var isUnchanged: Bool {
        config.kind == data.current.kind
            && (config.kind != "s3" || (config.bucket == data.current.bucket && config.endpoint == data.current.endpoint && secret.isEmpty))
    }

    var body: some View {
        ThemedForm {
            Section("Where Photos Are Kept") {
                Text(data.description)
                Fact("Originals", Format.bytes(data.bytes))
            }
            if let task {
                Section {
                    TaskProgressRow(task: task)
                    if task.failed > 0, !task.isRunning {
                        Notice("Some files didn’t copy, so the storage wasn’t switched. Try again: files already copied are skipped.", kind: .warning)
                    }
                }
            }
            Section("Change Storage") {
                Picker("Kind", selection: $config.kind) {
                    if !data.serverless { Text("This Server").tag("local") }
                    Text("S3 Bucket").tag("s3")
                    Text("Vercel Blob").tag("blob")
                }
                if config.kind == "s3" { bucket }
                if config.kind == "blob" { blob }
            }
            Section {
                if let result { Notice(result.message, kind: result.ok ? .info : .danger) }
                Button("Test Connection", systemImage: "checkmark.seal", action: test).unavailable(isBusy)
                Button(data.bytes > 0 ? "Copy and Switch" : "Switch", systemImage: "arrow.left.arrow.right", action: switchOver)
                    .unavailable(isBusy || isUnchanged)
            }
        }
        .task(id: data.job?.id) {
            if let running = data.job, running.isRunning { await app.follow(running) { task = $0 } }
        }
    }

    @ViewBuilder private var bucket: some View {
        Picker("Service", selection: Binding { service.id } set: { choose($0) }) {
            ForEach(Self.services, id: \.id) { Text($0.name).tag($0.id) }
        }
        code("Endpoint", \.endpoint, service.endpoint)
        code("Bucket", \.bucket, "")
        code("Region", \.region, service.region)
        code("Access key ID", \.accessKeyId, "")
        Field("Secret access key", note: service.keys) {
            SecureField(data.current.hasSecret == true ? "Saved; leave blank to keep" : "", text: $secret)
        }
        Toggle("Bucket in the Path", isOn: Binding { config.pathStyle ?? service.pathStyle } set: { config.pathStyle = $0 })
    }

    @ViewBuilder private var blob: some View {
        if data.blobInEnvironment {
            Text("This deployment has a Blob store connected, so there’s nothing to fill in.").foregroundStyle(palette.muted)
        } else {
            Field("Read-write token", note: "Create a private Blob store in your Vercel project’s Storage tab, then copy its token here.") {
                SecureField(data.current.hasToken == true ? "Saved; leave blank to keep" : "vercel_blob_rw_…", text: $token)
            }
        }
    }

    private func code(_ label: String, _ key: WritableKeyPath<StorageData.Config, String?>, _ prompt: String) -> some View {
        TextInput(label, text: Binding { config[keyPath: key] ?? "" } set: { config[keyPath: key] = $0 }, prompt: prompt)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
    }

    private func choose(_ id: String) {
        config.preset = id
        config.pathStyle = service.pathStyle
        let region = config.region ?? ""
        if region.isEmpty || Self.services.contains(where: { $0.region == region }) { config.region = service.region }
    }

    private var payload: JSONValue {
        switch config.kind {
        case "s3":
            [
                "kind": "s3", "preset": .string(service.id), "endpoint": .string(config.endpoint ?? ""),
                "region": .string(config.region ?? ""), "bucket": .string(config.bucket ?? ""),
                "accessKeyId": .string(config.accessKeyId ?? ""), "secretAccessKey": .string(secret),
                "pathStyle": .bool(config.pathStyle ?? service.pathStyle),
            ]
        case "blob": ["kind": "blob", "token": .string(token)]
        default: ["kind": "local"]
        }
    }

    private func test() {
        struct Answer: Decodable {
            var problem: String?
            var warning: String?
        }
        guard let api = app.api else { return }
        working = "test"
        result = nil
        Task {
            defer { working = nil }
            do {
                let answer = try await api.post("storage", ["action": "test", "config": payload], as: Answer.self)
                result =
                    answer.problem.map { (false, $0) } ?? answer.warning.map { (false, $0) }
                    ?? (true, "It works: a test file was saved, read back and removed.")
            } catch {
                result = (false, error.localizedDescription)
            }
        }
    }

    private func switchOver() {
        struct Answer: Decodable {
            var job: SiteTask?
            var warning: String?
        }
        let copy = data.bytes > 0
        Task {
            guard let api = app.api,
                await Confirm.ask(
                    copy ? "Copy Everything and Switch?" : "Switch Storage?",
                    copy
                        ? "Every photo, video, thumbnail and backup (\(Format.bytes(data.bytes)) of originals, plus thumbnails) is copied to the new storage, checked, and then used from there. That can take a while; the site carries on as normal meanwhile. The old copies are left where they are, for you to remove when you’re happy."
                        : "New photos will be kept in the new storage.", action: copy ? "Copy and Switch" : "Switch", destructive: false)
            else { return }
            working = "switch"
            result = nil
            defer { working = nil }
            do {
                let answer = try await api.post(
                    "storage", ["action": "switch", "config": payload, "copy": .bool(copy)], as: Answer.self)
                if let warning = answer.warning { result = (false, warning) }
                if let job = answer.job {
                    await app.follow(job) { task = $0 }
                    if let task, task.status == "done", task.failed == 0 { Toast.show("Everything copied. Switched.") }
                } else {
                    Toast.show("Storage switched")
                    app.changed()
                }
            } catch {
                result = (false, error.localizedDescription)
            }
        }
    }
}

// MARK: Backups

struct BackupsView: View {
    var body: some View {
        ResourceView("backups", as: BackupsData.self) { BackupList(data: $0) }.navigationTitle("Backups")
    }
}

private struct BackupList: View {
    var data: BackupsData
    @State private var working: String?
    @State private var file: SharedFile?
    @State private var isImporting = false
    @State private var progress: Double?
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        ThemedList {
            Section {
                Button("Back Up Now", systemImage: "externaldrive.badge.plus") {
                    Task { await send("create", nil, "Backup saved") }
                }
                Button("Restore From a File", systemImage: "square.and.arrow.down") { isImporting = true }
                Button("Download Everything", systemImage: "arrow.down.doc") {
                    Task {
                        guard
                            await Confirm.ask(
                                "Download Everything?",
                                "A ZIP of the whole site, with \(Format.bytes(data.originalBytes)) of photos and videos. It’s kept on this device until you’ve saved it somewhere.",
                                action: "Download", destructive: false)
                        else { return }
                        await download("backups/everything", as: "Gallery.zip")
                    }
                }
                if let progress { ProgressView(value: progress) }
            } footer: {
                Text(
                    "Photos and videos aren’t in these backups. Download Everything includes them (\(Format.bytes(data.originalBytes)) of originals)."
                )
            }
            .unavailable(working != nil)
            Section("Saved") {
                if data.backups.isEmpty { Text("No backups yet").foregroundStyle(palette.muted) }
                ForEach(data.backups) { backup in
                    Menu {
                        Button("Share", systemImage: "square.and.arrow.up") { Task { await download("backups/\(backup.name)", as: backup.name) } }
                        Button("Restore", systemImage: "clock.arrow.circlepath") { Task { await restore(backup) } }
                        Button("Delete", systemImage: "trash", role: .destructive) { Task { await remove(backup) } }
                    } label: {
                        HStack {
                            RowText(Format.dateTime(backup.createdAt), "\(Self.reason(backup.reason)) · \(Format.bytes(backup.size))")
                            if working == backup.name { ProgressView() } else { Image(systemName: "ellipsis").foregroundStyle(palette.muted) }
                        }
                        .contentShape(.rect)
                    }
                    .foregroundStyle(palette.text)
                    .swipeActions { Button("Delete", systemImage: "trash") { Task { await remove(backup) } }.tint(.red) }
                }
            }
            .unavailable(working != nil)
        }
        .sheet(item: $file) { ShareSheet(items: [$0.url]) }
        .fileImporter(isPresented: $isImporting, allowedContentTypes: [.gzip, .data]) { result in
            if case .success(let url) = result { Task { await upload(url) } }
        }
    }

    private static func reason(_ reason: String) -> String {
        switch reason {
        case "update": "Before an update"
        case "manual": "Made by hand"
        case "restore": "Before a restore"
        case "upload": "Uploaded"
        default: reason.capitalized
        }
    }

    private func send(_ action: String, _ name: String?, _ done: String) async {
        working = name ?? action
        await app.perform(done) { try await $0.post("backups", ["action": .string(action), "name": .optional(name)]) }
        working = nil
    }

    private func restore(_ backup: BackupsData.Backup) async {
        guard
            await Confirm.ask(
                "Restore the Backup From \(Format.dateTime(backup.createdAt))?",
                "Albums, settings and everything else in the admin go back to how they were then. Photos and videos added since stay on disk but drop out of their albums. What’s there now is backed up first.",
                action: "Restore Backup")
        else { return }
        await send("restore", backup.name, "Backup restored")
    }

    private func remove(_ backup: BackupsData.Backup) async {
        guard
            await Confirm.ask(
                "Delete This Backup?", "The backup from \(Format.dateTime(backup.createdAt)) is deleted for good.", action: "Delete Backup")
        else { return }
        await send("delete", backup.name, "Backup deleted")
    }

    private func download(_ path: String, as name: String) async {
        guard let api = app.api else { return }
        working = path
        progress = 0
        do {
            file = SharedFile(url: try await api.download(path, as: name) { done in Task { @MainActor in progress = done } })
        } catch {
            app.failed(error)
        }
        working = nil
        progress = nil
    }

    /// Adds a backup from elsewhere, then offers to restore it.
    private func upload(_ url: URL) async {
        struct Saved: Decodable { var name: String }
        guard let api = app.api else { return }
        let mayRead = url.startAccessingSecurityScopedResource()
        defer { if mayRead { url.stopAccessingSecurityScopedResource() } }
        working = "upload"
        progress = 0
        do {
            let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            let reply = try await api.sendInPieces("backups/upload", file: url, name: url.lastPathComponent, size: size) { sent in
                Task { @MainActor in progress = Double(sent) / Double(max(size, 1)) }
            }
            let name = try (API.decode(reply) as Saved).name
            let backup = try await api.get("backups", as: BackupsData.self).backups.first { $0.name == name }
            app.changed()
            working = nil
            progress = nil
            if let backup { await restore(backup) }
        } catch {
            app.failed(error)
            working = nil
            progress = nil
        }
    }
}

// MARK: Updates

struct UpdatesView: View {
    var body: some View {
        ResourceView("updates", as: UpdatesData.self) { UpdatesContent(data: $0) }.navigationTitle("Updates")
    }
}

private struct UpdatesContent: View {
    var data: UpdatesData
    @State private var token = ""
    @State private var working: String?
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    private var status: UpdatesData.Status { data.status }

    var body: some View {
        ThemedList {
            switch status.state {
            case "upstream":
                Section { Text("Every push to \(status.repo) is deployed.") } header: { Text("Deployed From the Original Repository") }
            case "disconnected": connect
            default:
                Section {
                    state
                    ForEach(changes, id: \.self) { change in
                        if let url = URL(string: change.url) {
                            Link(destination: url) { RowText(change.message, Format.dateTime(change.date)) }
                        }
                    }
                    if let more = status.more, more > 0 { Text("and \(more) more").foregroundStyle(palette.muted) }
                }
                Section {
                    if status.state == "available" { Button("Update Now", systemImage: "arrow.down.circle", action: update) }
                    Button("Check Again", systemImage: "arrow.clockwise") { Task { await send("check") } }
                } footer: {
                    if let checked = status.checkedAt { Text("Checked \(Format.dateTime(checked))") }
                }
                if !data.image {
                    Section {
                        Button("Forget Token", systemImage: "trash", role: .destructive, action: disconnect)
                    } header: {
                        Text("GitHub")
                    } footer: {
                        Text(
                            "Updates are written to \(status.repo) with the token you added. Anything you change in .github there is left alone.")
                    }
                }
            }
        }
        .unavailable(working != nil)
        .overlay { if working != nil { ProgressView().controlSize(.large) } }
        .task(id: status.state) {
            // While Vercel builds the update, look again now and then until it's live.
            guard status.state == "deploying" else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(20))
                if !Task.isCancelled { app.changed() }
            }
        }
    }

    private var changes: [UpdatesData.Version] {
        guard ["pull", "available"].contains(status.state) else { return [] }
        if let changes = status.changes, !changes.isEmpty { return changes }
        return status.state == "available" ? [status.latest].compactMap { $0 } : []
    }

    @ViewBuilder private var state: some View {
        switch status.state {
        case "pull":
            RowText("A new version is available", status.latest.map { "From \(Format.dateTime($0.date))" } ?? "")
            VStack(alignment: .leading, spacing: 8) {
                Text("Run this in the folder with docker-compose.yml:").font(.footnote).foregroundStyle(palette.muted)
                Text(Self.command).font(.footnote.monospaced()).textSelection(.enabled)
            }
            CopyButton(title: "Copy Command", text: Self.command)
        case "available":
            RowText(
                "An update is available",
                Format.list(
                    status.latest.map { "From \(Format.dateTime($0.date))" },
                    status.files.map { "changes \(Format.plural($0, "file")) in \(status.repo)" }))
        case "deploying": RowText("Deploying", "Vercel is building \(status.repo). This page checks every 20 seconds.")
        case "error": Notice(status.message ?? "Couldn’t check for updates.", kind: .danger)
        default:
            Label {
                RowText("Up to date", status.version.map { "\($0.message) · \(Format.dateTime($0.date))" } ?? "")
            } icon: {
                Image(systemName: "checkmark.circle").foregroundStyle(palette.success)
            }
        }
    }
    private static let command = "docker compose pull && docker compose up -d"

    private var connect: some View {
        Section {
            if let link = status.tokenUrl.flatMap(URL.init(string:)) { Link("Create a Token on GitHub", destination: link) }
            Field("Token") {
                SecureField("github_pat_…", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            Button("Connect") {
                Task { if await send("connect", ["token": .string(token)]) { token = "" } }
            }
            .unavailable(token.trimmingCharacters(in: .whitespaces).isEmpty)
        } header: {
            Text("Connect to GitHub")
        } footer: {
            Text(
                "The form is filled in: under Repository access, choose Only select repositories and pick \(status.repo), then Generate token. Copy it and paste it here."
            )
        }
    }

    @discardableResult
    private func send(_ action: String, _ extra: [String: JSONValue] = [:], done: String? = nil) async -> Bool {
        working = action
        defer { working = nil }
        return await app.perform(done) {
            try await $0.post("updates", .object(extra.merging(["action": .string(action)]) { $1 }))
        }
    }

    private func update() {
        Task {
            guard
                await Confirm.ask(
                    "Update to the Latest Version?",
                    "One commit is added to \(status.repo), changing \(Format.plural(status.files ?? 0, "file")), and Vercel deploys it in a few minutes. The site carries on meanwhile, and the database is backed up before anything in it changes. Changes you’ve made to the code in your copy are replaced.",
                    action: "Update", destructive: false)
            else { return }
            await send("update", done: "Updated. Vercel is deploying it.")
        }
    }

    private func disconnect() {
        Task {
            guard
                await Confirm.ask(
                    "Forget the GitHub Token?",
                    "The site stops checking for updates until a token is added again. You can also delete the token on GitHub.",
                    action: "Forget Token")
            else { return }
            await send("disconnect")
        }
    }
}

// MARK: Errors

struct ErrorsView: View {
    @State private var showsFixed = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        ResourceView("errors", as: ErrorsData.self) { data in
            let open = data.errors.filter { $0.resolvedAt == nil }
            let fixed = data.errors.filter { $0.resolvedAt != nil }
            let shown = showsFixed ? fixed : open
            ThemedList {
                FilterRow(
                    options: [.init(value: false, label: "Open", count: open.count), .init(value: true, label: "Fixed", count: fixed.count)],
                    selection: $showsFixed)
                Section {
                    if shown.isEmpty {
                        EmptyRow(
                            title: showsFixed ? "Nothing Marked Fixed" : "Nothing Has Gone Wrong", message: "Errors on the site are listed here.",
                            icon: "checkmark.circle")
                    }
                    ForEach(shown) { error in
                        NavigationLink(value: Route.error(error.id)) {
                            VStack(alignment: .leading, spacing: 5) {
                                HStack {
                                    Badge(error.source == "server" ? "Server" : "Browser", error.source == "server" ? .danger : .warning)
                                    Text("\(Format.plural(error.count, "time")) · last \(Format.dateTime(error.lastSeen))")
                                        .font(.caption).foregroundStyle(palette.muted)
                                }
                                Text("\(error.name): \(error.message)").font(.subheadline).lineLimit(3)
                            }
                        }
                        .swipeActions {
                            Button(showsFixed ? "Reopen" : "Fixed", systemImage: showsFixed ? "arrow.uturn.backward" : "checkmark") {
                                act(showsFixed ? "reopen" : "resolve", error.id, showsFixed ? "Reopened" : "Marked fixed")
                            }
                            .tint(palette.success)
                        }
                    }
                }
                Section("Observability") {
                    service("Sentry-compatible reporting", data.observability.sentry, "Set SENTRY_DSN.")
                    service("OpenTelemetry tracing", data.observability.tracing?.isEmpty == false, "Set OTEL_EXPORTER_OTLP_ENDPOINT.")
                    service("JSON logs", data.observability.jsonLogs, "Set LOG_FORMAT=json.")
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Errors", systemImage: "ellipsis") {
                        Button("Mark All Fixed", systemImage: "checkmark") { act("resolve-all", nil, "All marked fixed") }.disabled(open.isEmpty)
                        Button("Send a Test Error", systemImage: "testtube.2") { act("test", nil, "Test error sent") }
                        Button("Clear Fixed Errors", systemImage: "trash", role: .destructive) { clear(fixed.count) }.disabled(fixed.isEmpty)
                    }
                }
            }
        }
        .navigationTitle("Errors")
    }

    private func service(_ name: String, _ isOn: Bool, _ hint: String) -> some View {
        HStack {
            RowText(name, isOn ? "" : hint)
            Badge(isOn ? "On" : "Off", isOn ? .success : .plain)
        }
    }

    private func act(_ action: String, _ id: Int?, _ done: String) {
        Task { await app.perform(done) { try await $0.post("errors", ["action": .string(action), "id": .optional(id)]) } }
    }

    private func clear(_ count: Int) {
        Task {
            guard
                await Confirm.ask(
                    "Clear Fixed Errors?",
                    "\(Format.plural(count, "kind")) of error marked fixed will be forgotten. If one happens again, it’s listed as new.",
                    action: "Clear Fixed")
            else { return }
            act("clear-resolved", nil, "Fixed errors cleared")
        }
    }
}

struct ErrorReportView: View {
    var id: Int
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ResourceView("errors", as: ErrorsData.self) { data in
            if let error = data.errors.first(where: { $0.id == id }) {
                ThemedList {
                    Section {
                        Text(error.name).font(.heading(22))
                        Text(error.message).textSelection(.enabled)
                    }
                    Section {
                        Fact("Where", error.source == "server" ? "Server" : "Browser")
                        if !error.path.isEmpty { Fact("Address", "\(error.method) \(error.path)".trimmingCharacters(in: .whitespaces)) }
                        Fact("Happened", Format.plural(error.count, "time"))
                        Fact("First seen", Format.dateTime(error.firstSeen))
                        Fact("Last seen", Format.dateTime(error.lastSeen))
                        if let fixed = error.resolvedAt { Fact("Marked fixed", Format.dateTime(fixed)) }
                        if !error.userAgent.isEmpty { Fact("Browser", error.userAgent) }
                    }
                    if !error.stack.isEmpty {
                        Section("Stack") {
                            ScrollView(.horizontal) { Text(error.stack).font(.caption.monospaced()).textSelection(.enabled) }
                            CopyButton(title: "Copy Details", text: "\(error.name): \(error.message)\n\(error.stack)")
                        }
                    }
                    Section {
                        Button(error.resolvedAt == nil ? "Mark Fixed" : "Reopen", systemImage: "checkmark.circle") {
                            Task {
                                let action = error.resolvedAt == nil ? "resolve" : "reopen"
                                await app.perform(error.resolvedAt == nil ? "Marked fixed" : "Reopened") {
                                    try await $0.post("errors", ["action": .string(action), "id": .int(id)])
                                }
                            }
                        }
                    }
                }
            } else {
                ContentUnavailableView("This Error Has Been Cleared", systemImage: "checkmark.circle")
            }
        }
        .navigationTitle("Error")
        .navigationBarTitleDisplayMode(.inline)
    }
}

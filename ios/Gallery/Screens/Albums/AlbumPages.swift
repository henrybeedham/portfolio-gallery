import Charts
import SwiftUI

/// Where the album's link goes, and who's been to look.
struct AlbumInsightsView: View {
    var id: Int
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette

    var body: some View {
        ResourceView("albums/\(id)", as: AlbumDetail.self) { data in
            let album = data.album
            ThemedList {
                Section {
                    if let url = app.api?.page("/\(album.slug)") {
                        Text(url.absoluteString).font(.callout).textSelection(.enabled)
                        CopyButton(title: "Copy Link", text: url.absoluteString, done: "Link copied")
                        ShareLink("Share Link", item: url)
                        Link(destination: url) { Label("Open in Browser", systemImage: "safari") }
                        NavigationLink(value: Route.gallery(slug: album.slug, preview: true)) {
                            Label("Preview as Visitors See It", systemImage: "eye")
                        }
                    }
                } header: {
                    Text("Share")
                } footer: {
                    if !album.isPublic { Text("Private: only you can open this link.") }
                    else if album.hasPassword { Text("Visitors need the album password.") }
                }
                if app.has(.analytics) { analytics(data) }
            }
        }
        .navigationTitle(app.has(.analytics) ? "Sharing and Analytics" : "Sharing")
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder private func analytics(_ data: AlbumDetail) -> some View {
        let days = data.activity
        let period = days.count >= 90 ? "Last 90 days" : "Since \(Format.shortDay(days.first?.day ?? data.album.createdAt))"
        StatRows(stats: [
            Stat(label: "Page views", value: Format.number(data.album.views)),
            Stat(label: "Photo downloads", value: Format.number(data.album.photoDownloads)),
            Stat(label: "Album downloads", value: Format.number(data.album.albumDownloads)),
        ])
        Section {
            ChartCard(title: "Views", note: "\(period) · \(Format.plural(days.reduce(0) { $0 + $1.views }, "view"))") {
                DailyChart(points: days.map { ($0.day, $0.views) }, unit: "Views", series: 1)
            }
            ChartCard(title: "Downloads", note: "\(period) · \(Format.plural(days.reduce(0) { $0 + $1.downloads }, "download"))") {
                DailyChart(points: days.map { ($0.day, $0.downloads) }, unit: "Downloads", series: 2)
            }
            Text(engagement(data.audience)).font(.subheadline)
        }
        Section("Where Visits Come From") {
            BarList(items: data.audience.sources, empty: "No visits recorded yet.") { Format.plural($0, "visit") }
        }
        Section("Devices") {
            BarList(items: data.audience.devices, series: 2, empty: "No visits recorded yet.") { Format.plural($0, "visit") }
        }
        if !data.audience.favourites.isEmpty {
            Section {
                FavouriteGrid(photos: data.audience.favourites)
            } header: {
                Text("Favourite Photos")
            } footer: {
                Text("Opened most, then downloaded.")
            }
        }
        Section {
            Button("Clear Analytics", role: .destructive) {
                Task {
                    guard
                        await Confirm.ask(
                            "Clear Analytics?", "Page views and download counts for this album and its photos will be reset to zero.",
                            action: "Clear Analytics")
                    else { return }
                    await app.perform("Analytics cleared") { try await $0.post("albums/\(id)", ["action": "clear-analytics"]) }
                }
            }
        } footer: {
            Text("Created \(Format.dateTime(data.album.createdAt)).")
        }
    }

    private func engagement(_ audience: AlbumDetail.Audience) -> String {
        guard let published = audience.publishedAt else { return "Not published yet: it needs to be public and have photos." }
        func later(_ hours: Double?) -> String? {
            guard let hours else { return nil }
            if hours < 1 { return "within the hour" }
            return hours < 48 ? "\(Format.plural(Int(hours.rounded()), "hour")) later" : "\(Format.plural(Int((hours / 24).rounded()), "day")) later"
        }
        var parts = ["Published \(Format.dateTime(published))"]
        parts.append(later(audience.hoursToView).map { "first opened \($0)" } ?? "not opened yet")
        if let download = later(audience.hoursToDownload) { parts.append("first downloaded from \(download)") }
        return parts.joined(separator: ", ") + "."
    }
}

struct FavouriteGrid: View {
    var photos: [FavouritePhoto]
    var showsAlbum = false
    @Environment(\.palette) private var palette
    @Environment(Router.self) private var router

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 10, alignment: .top)], spacing: 14) {
            ForEach(photos) { photo in
                VStack(alignment: .leading, spacing: 4) {
                    PhotoTile(image: photo.image, size: .small, corner: 10)
                    HStack(spacing: 8) {
                        Label("\(photo.opens)", systemImage: "eye")
                        Label("\(photo.downloads)", systemImage: "arrow.down.circle")
                    }
                    .font(.caption2)
                    .labelIconToTitleSpacing(3)
                    .foregroundStyle(palette.muted)
                    if showsAlbum { Text(photo.albumTitle).font(.caption2).foregroundStyle(palette.muted).lineLimit(1) }
                }
                .onTapGesture { if showsAlbum { router.push(.album(photo.albumId)) } }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(
                    "\(photo.name), opened \(Format.plural(photo.opens, "time")), downloaded \(Format.plural(photo.downloads, "time"))")
            }
        }
        .padding(.vertical, 6)
    }
}

/// Jobs the site can do to an album's files.
struct AlbumMaintenanceView: View {
    var id: Int
    var body: some View {
        ResourceView("albums/\(id)", as: AlbumDetail.self) { MaintenanceContent(data: $0) }
            .navigationTitle("Maintenance")
            .navigationBarTitleDisplayMode(.inline)
    }
}

private struct MaintenanceContent: View {
    var data: AlbumDetail
    @State private var task: SiteTask?
    @State private var folder: Folder?
    @State private var isScanning = false
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router

    private struct Folder: Decodable {
        var dir: String
        var files: Int
        var sample: [String]
    }
    private var isRunning: Bool { task?.isRunning == true }
    private var count: Int { data.stats.count }

    var body: some View {
        ThemedList {
            if let task { Section { TaskProgressRow(task: task) } }
            Section {
                Button("Regenerate Thumbnails", systemImage: "arrow.clockwise") {
                    start("regenerate", asking: "This re-processes all \(Format.plural(count, "photo")) and may take a while for large albums.")
                }
                Button("Re-extract Metadata", systemImage: "camera") { start("refresh-metadata") }
            } footer: {
                Text("Dates, captions and tags are read from the files again.")
            }
            .unavailable(isRunning || count == 0)
            if !data.serverless {
                Section {
                    if let folder {
                        Text(folder.dir).font(.footnote.monospaced()).textSelection(.enabled)
                        if folder.files > 0 {
                            Text("\(Format.plural(folder.files, "image")) ready to import: \(folder.sample.joined(separator: ", "))\(folder.files > folder.sample.count ? ", …" : "")")
                                .font(.subheadline)
                        } else {
                            Text("No images found in this folder.").foregroundStyle(.secondary)
                        }
                    }
                    Button(isScanning ? "Scanning…" : "Rescan", systemImage: "folder.badge.questionmark") { Task { await scan() } }
                        .unavailable(isScanning)
                    Button("Import", systemImage: "square.and.arrow.down.on.square") {
                        start("import", asking: "Import \(Format.plural(folder?.files ?? 0, "image")) into this album?")
                    }
                    .unavailable(isRunning || (folder?.files ?? 0) == 0)
                } header: {
                    Text("Import From Server Folder")
                }
            }
            Section {
                Button("Delete Album", systemImage: "trash", role: .destructive) {
                    Task { if await app.deleteAlbum(id: data.album.id, title: data.album.title, count: count) { router.show(.albums) } }
                }
            }
        }
        .task {
            if !data.serverless { await scan() }
            if let running = data.job, task == nil { await follow(running) }
        }
    }

    private func scan() async {
        guard let api = app.api else { return }
        isScanning = true
        defer { isScanning = false }
        do { folder = try await api.post("albums/\(data.album.id)", ["action": "import-scan"], as: Folder.self) } catch { app.failed(error) }
    }

    private func start(_ action: String, asking message: String? = nil) {
        Task {
            if let message, !(await Confirm.ask("Start Maintenance Task?", message, action: "Start", destructive: false)) { return }
            guard let api = app.api else { return }
            do {
                await follow(try await api.post("albums/\(data.album.id)", ["action": .string(action)], as: TaskAnswer.self).job)
                if action == "import" { await scan() }
            } catch {
                app.failed(error)
            }
        }
    }

    private func follow(_ started: SiteTask) async {
        await app.follow(started) { task = $0 }
        if let task, !task.isRunning {
            Toast.show(
                "\(task.label) finished: \(task.done - task.failed) done\(task.failed > 0 ? ", \(task.failed) failed" : "")",
                isError: task.failed > 0)
        }
    }
}

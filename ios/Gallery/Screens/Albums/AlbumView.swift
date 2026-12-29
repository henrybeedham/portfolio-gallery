import PhotosUI
import SwiftUI

struct AlbumView: View {
    var id: Int
    var body: some View {
        ResourceView("albums/\(id)", as: AlbumDetail.self) { AlbumContent(data: $0) }
            .navigationBarTitleDisplayMode(.inline)
    }
}

/// An album: what it's called and how it's doing, over its photos.
private struct AlbumContent: View {
    var data: AlbumDetail
    @State private var model = PhotoManager()
    @State private var isEditing = false
    @State private var isOrganising = false
    @State private var isPicking = false
    @State private var isImporting = false
    @State private var picked: [PhotosPickerItem] = []
    @State private var viewing: Photo?
    @Namespace private var zoom
    @AppStorage("album-large-tiles") private var isLarge = false
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss

    private var album: AlbumDetail.Info { data.album }
    private var uploads: UploadCenter { .shared }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16, pinnedViews: .sectionHeaders) {
                AlbumHeader(data: data, edit: { isEditing = true }).padding(.horizontal, 20)
                if let batch = uploads.batch(for: album.id) { UploadProgressView(batch: batch).padding(.horizontal, 20) }
                if data.photos.isEmpty { empty } else { photos }
            }
            .padding(.vertical, 12)
        }
        .navigationTitle(model.isSelecting ? selectionTitle : album.title)
        .toolbar { toolbar }
        .toolbar(model.isSelecting ? .hidden : .automatic, for: .tabBar)
        .photosPicker(
            isPresented: $isPicking, selection: $picked, matching: .any(of: [.images, .videos]), preferredItemEncoding: .current)
        .onChange(of: picked) {
            guard !picked.isEmpty else { return }
            upload(picked.map(UploadCenter.Source.picked))
            picked = []
        }
        .fileImporter(isPresented: $isImporting, allowedContentTypes: [.image, .movie], allowsMultipleSelection: true) { result in
            switch result {
            case .success(let files): upload(files.map(UploadCenter.Source.file))
            case .failure(let error): app.failed(error)
            }
        }
        .dropDestination(for: PickedFile.self) { files, _ in
            upload(files.map { .file($0.file.url) })
            return !files.isEmpty
        }
        .sheet(isPresented: $isEditing) { AlbumFormSheet(editing: data) }
        .sheet(isPresented: $isOrganising) { OrganiseSheet(albumId: album.id) }
        .fullScreenCover(item: $viewing) { photo in
            PhotoViewer(photos: model.arranged(data).flatMap(\.photos), details: details, current: photo.id) { photo in
                Divider()
                PhotoActions(photo: photo, data: data, model: model)
            }
            .navigationTransition(.zoom(sourceID: photo.id, in: zoom))
        }
        .onChange(of: data.photos.map(\.id)) { _, ids in model.selected.formIntersection(ids) }
    }

    private var selectionTitle: String { model.selected.isEmpty ? "Select Photos" : "\(model.selected.count) Selected" }

    private func upload(_ sources: [UploadCenter.Source]) {
        let section = data.sections.contains { $0.id == model.uploadSection } ? model.uploadSection : nil
        uploads.send(sources, to: album.id, title: album.title, section: section, app: app)
    }

    private func details(_ photo: Photo) -> [(String, String)] {
        let tags = data.tags.filter { photo.tags?.contains($0.id) == true }.map(\.name)
        let section = data.sections.first { $0.id == photo.section }?.title
        return [section.map { ("Section", $0) }, tags.isEmpty ? nil : ("Tags", tags.joined(separator: ", "))].compactMap { $0 }
    }

    // MARK: Toolbar

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if model.isSelecting {
            ToolbarItem(placement: .topBarLeading) {
                Button(model.selected.count == model.shown(data).count ? "Deselect All" : "Select All") {
                    model.toggleAll(model.shown(data))
                }
            }
            ToolbarItem(placement: .topBarTrailing) { Button("Done") { withAnimation { model.stopSelecting() } } }
            ToolbarItemGroup(placement: .bottomBar) {
                SelectionActions(data: data, model: model)
            }
        } else {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Add Photos", systemImage: "plus") {
                    Button("From Photos", systemImage: "photo.on.rectangle") { isPicking = true }
                    Button("From Files", systemImage: "folder") { isImporting = true }
                    if !data.sections.isEmpty {
                        Picker("Upload Into", selection: $model.uploadSection) {
                            Text("No section").tag(Int?.none)
                            ForEach(data.sections) { Text($0.title).tag(Int?.some($0.id)) }
                        }
                        .pickerStyle(.menu)
                    }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Album", systemImage: "ellipsis") {
                    if !data.photos.isEmpty {
                        Button("Select Photos", systemImage: "checkmark.circle") { withAnimation { model.isSelecting = true } }
                        Picker("Sort By", systemImage: "arrow.up.arrow.down", selection: $model.sort) {
                            ForEach(PhotoSort.allCases, id: \.self) { Text($0.label).tag($0) }
                        }
                        .pickerStyle(.menu)
                        if !data.sections.isEmpty {
                            Picker("Show", systemImage: "line.3.horizontal.decrease", selection: $model.show) {
                                Text("All sections").tag(PhotoManager.Show.all)
                                ForEach(data.sections) { Text($0.title).tag(PhotoManager.Show.section($0.id)) }
                                Text("No section").tag(PhotoManager.Show.none)
                            }
                            .pickerStyle(.menu)
                        }
                        Toggle("Large Thumbnails", systemImage: "square.grid.2x2", isOn: $isLarge)
                        Divider()
                    }
                    Button("Edit Details", systemImage: "pencil") { isEditing = true }
                    Button("Tags and Sections", systemImage: "tag") { isOrganising = true }
                    Button(app.has(.analytics) ? "Sharing and Analytics" : "Sharing", systemImage: "chart.bar") {
                        router.push(.albumInsights(album.id))
                    }
                    Button("Maintenance", systemImage: "wrench.and.screwdriver") { router.push(.albumMaintenance(album.id)) }
                    Divider()
                    Button("Delete Album", systemImage: "trash", role: .destructive) {
                        Task { if await app.deleteAlbum(id: album.id, title: album.title, count: data.stats.count) { dismiss() } }
                    }
                }
            }
        }
    }

    // MARK: Photos

    private var empty: some View {
        ContentUnavailableView {
            Label("No Photos Yet", systemImage: "photo.badge.plus")
        } description: {
            Text("Add some from your library or Files, or share them here from another app.")
        } actions: {
            Button("Add Photos") { isPicking = true }.buttonStyle(.glassProminent).foregroundStyle(palette.onTint)
        }
        .padding(.top, 20)
    }

    @ViewBuilder private var photos: some View {
        let groups = model.arranged(data)
        let columns = [GridItem(.adaptive(minimum: isLarge ? 170 : 104), spacing: 4)]
        ForEach(groups) { group in
            Section {
                if !model.collapsed.contains(group.id) {
                    if let text = group.section?.description, !text.isEmpty {
                        Text(text).font(.subheadline).foregroundStyle(palette.muted).padding(.horizontal, 20)
                    }
                    if group.photos.isEmpty {
                        Text(model.show == .none ? "Every photo is in a section." : "No photos in this section yet.")
                            .font(.subheadline).foregroundStyle(palette.muted).padding(.horizontal, 20)
                    }
                    LazyVGrid(columns: columns, spacing: 4) {
                        ForEach(group.photos) { photo in tile(photo) }
                    }
                    .padding(.horizontal, 4)
                }
            } header: {
                if groups.count > 1 || group.section != nil { header(group) }
            }
        }
    }

    private func header(_ group: PhotoManager.Group) -> some View {
        HStack(spacing: 8) {
            Button {
                withAnimation(.snappy) { model.collapsed.formSymmetricDifference([group.id]) }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "chevron.down")
                        .font(.caption.bold())
                        .rotationEffect(.degrees(model.collapsed.contains(group.id) ? -90 : 0))
                    Text(group.section?.title ?? "Not in a section").font(.heading(18, relativeTo: .headline)).lineLimit(1)
                    Text("\(group.photos.count)").font(.subheadline).foregroundStyle(palette.muted)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint(model.collapsed.contains(group.id) ? "Shows its photos" : "Hides its photos")
            Spacer()
            if model.isSelecting {
                Button(group.photos.allSatisfy { model.selected.contains($0.id) } ? "Deselect" : "Select All") { model.toggleAll(group.photos) }
                    .font(.subheadline)
            } else if let section = group.section {
                Button("Upload Here", systemImage: "plus") {
                    model.uploadSection = section.id
                    isPicking = true
                }
                .labelStyle(.iconOnly)
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 10)
        .background(palette.background.opacity(0.94))
    }

    private func tile(_ photo: Photo) -> some View {
        let isSelected = model.selected.contains(photo.id)
        return Button {
            if model.isSelecting { model.toggle(photo.id) } else { viewing = photo }
        } label: {
            PhotoTile(image: photo.image, size: isLarge ? .thumb : .small, placeholder: photo.placeholder)
                .overlay(alignment: .topLeading) { marks(photo) }
                .overlay(alignment: .bottomTrailing) {
                    if model.isSelecting {
                        Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                            .symbolRenderingMode(.palette)
                            .foregroundStyle(isSelected ? palette.onTint : .white, isSelected ? palette.tint : .black.opacity(0.25))
                            .font(.title3)
                            .padding(6)
                    } else if photo.isVideo {
                        Label(Format.duration(photo.duration), systemImage: "play.fill")
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(.white)
                            .shadow(radius: 3)
                            .padding(6)
                    }
                }
                .overlay { if isSelected { Rectangle().strokeBorder(palette.tint, lineWidth: 3) } }
        }
        .buttonStyle(.plain)
        .matchedTransitionSource(id: photo.id, in: zoom)
        .contextMenu {
            if model.isSelecting {
                Button("Select to Here", systemImage: "arrow.left.and.right") { model.selectRange(to: photo.id, in: data) }
            } else {
                Button("Select", systemImage: "checkmark.circle") {
                    model.isSelecting = true
                    model.toggle(photo.id)
                }
                PhotoActions(photo: photo, data: data, model: model)
            }
        }
        .accessibilityLabel(photo.name)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    @ViewBuilder private func marks(_ photo: Photo) -> some View {
        HStack(spacing: 4) {
            if photo.id == album.coverPhotoId { mark("star.fill", "Cover") }
            if photo.id == album.backgroundPhotoId { mark("rectangle.fill.on.rectangle.fill", "Background") }
        }
        .padding(5)
    }

    private func mark(_ icon: String, _ label: String) -> some View {
        Image(systemName: icon)
            .font(.caption2)
            .foregroundStyle(palette.onTint)
            .padding(5)
            .background(palette.tint, in: .circle)
            .accessibilityLabel(label)
    }
}

/// How the photos are being looked at, and which are selected.
@MainActor @Observable
final class PhotoManager {
    enum Show: Hashable {
        case all, none
        case section(Int)
    }
    struct Group: Identifiable {
        var id: String
        var section: AlbumSection?
        var photos: [Photo]
    }

    var sort = PhotoSort.oldest { didSet { if sort == .random { seed = .random(in: 1...1_000_000_000) } } }
    private var seed: UInt32 = 1
    var show = Show.all
    var collapsed: Set<String> = []
    var uploadSection: Int?
    var isSelecting = false
    var selected: Set<Int> = []
    private var anchor: Int?

    func shown(_ data: AlbumDetail) -> [Photo] {
        switch show {
        case .all: data.photos
        case .none: data.photos.filter { $0.section == nil }
        case .section(let id): data.photos.filter { $0.section == id }
        }
    }

    /// As visitors see it: photos without a section, then each section.
    func arranged(_ data: AlbumDetail) -> [Group] {
        let sorted = sort.apply(shown(data), seed: seed)
        guard !data.sections.isEmpty, show == .all else {
            if case .section(let id) = show { return [Group(id: "all", section: data.sections.first { $0.id == id }, photos: sorted)] }
            return [Group(id: "all", section: nil, photos: sorted)]
        }
        let bySection = Dictionary(grouping: sorted, by: \.section)
        let loose = bySection[nil] ?? []
        return (loose.isEmpty ? [] : [Group(id: "none", section: nil, photos: loose)])
            + data.sections.map { Group(id: "s\($0.id)", section: $0, photos: bySection[$0.id] ?? []) }
    }

    func toggle(_ id: Int) {
        selected.formSymmetricDifference([id])
        anchor = id
    }

    func toggleAll(_ photos: [Photo]) {
        let ids = Set(photos.map(\.id))
        if ids.isSubset(of: selected) { selected.subtract(ids) } else { selected.formUnion(ids) }
    }

    /// Everything between the photo tapped last and this one.
    func selectRange(to id: Int, in data: AlbumDetail) {
        let order = arranged(data).filter { !collapsed.contains($0.id) }.flatMap { $0.photos.map(\.id) }
        guard let end = order.firstIndex(of: id) else { return }
        let start = anchor.flatMap(order.firstIndex(of:)) ?? end
        selected.formUnion(order[min(start, end)...max(start, end)])
        anchor = id
    }

    func stopSelecting() {
        isSelecting = false
        selected = []
        anchor = nil
    }

    // MARK: Changes

    func delete(_ ids: [Int], names: String?, in data: AlbumDetail, app: AppModel) async {
        let what = Format.plural(ids.count, "photo")
        guard
            await Confirm.ask(
                names == nil ? "Delete \(what)?" : "Delete This Photo?",
                names.map { "“\($0)” will be permanently removed." }
                    ?? "The original files and generated thumbnails will be permanently removed.", action: "Delete")
        else { return }
        if await app.perform("Deleted \(what)", { try await $0.post("albums/\(data.album.id)", ["action": "delete-photos", "ids": .ints(ids)]) }) {
            selected.subtract(ids)
            if selected.isEmpty { stopSelecting() }
        }
    }

    func move(_ ids: [Int], to section: AlbumSection?, in data: AlbumDetail, app: AppModel) async {
        let what = Format.plural(ids.count, "photo")
        await app.perform(section.map { "Moved \(what) to “\($0.title)”" } ?? "Took \(what) out of their section") {
            try await $0.post(
                "albums/\(data.album.id)", ["action": "assign-section", "sectionId": .optional(section?.id), "ids": .ints(ids)])
        }
    }

    func tag(_ ids: [Int], _ tag: Tag, applied: Bool, in data: AlbumDetail, app: AppModel) async {
        let what = Format.plural(ids.count, "photo")
        await app.perform(applied ? "Tagged \(what) “\(tag.name)”" : "Removed “\(tag.name)” from \(what)") {
            try await $0.post(
                "albums/\(data.album.id)",
                ["action": "tag-photos", "tagId": .int(tag.id), "ids": .ints(ids), "applied": .bool(applied)])
        }
    }
}

/// What can be done to one photo, in its menu and in the viewer's.
private struct PhotoActions: View {
    var photo: Photo
    var data: AlbumDetail
    var model: PhotoManager
    @Environment(AppModel.self) private var app

    var body: some View {
        let isBackground = photo.id == data.album.backgroundPhotoId
        Button("Set as Cover", systemImage: "star") { set("set-cover", photo.id, "Cover updated") }
            .disabled(photo.id == data.album.coverPhotoId)
        Button(isBackground ? "Clear Background" : "Set as Background", systemImage: "rectangle.on.rectangle") {
            set("set-background", isBackground ? nil : photo.id, isBackground ? "Background cleared" : "Background updated")
        }
        if !data.sections.isEmpty { MoveMenu(data: data) { section in Task { await model.move([photo.id], to: section, in: data, app: app) } } }
        if !data.tags.isEmpty {
            Menu("Tags", systemImage: "tag") {
                ForEach(data.tags) { tag in
                    let isOn = photo.tags?.contains(tag.id) == true
                    Toggle(tag.name, isOn: Binding { isOn } set: { on in Task { await model.tag([photo.id], tag, applied: on, in: data, app: app) } })
                }
            }
        }
        Button("Delete Photo", systemImage: "trash", role: .destructive) {
            Task { await model.delete([photo.id], names: photo.name, in: data, app: app) }
        }
    }

    private func set(_ action: String, _ id: Int?, _ done: String) {
        Task {
            await app.perform(done) {
                try await $0.post("albums/\(data.album.id)", ["action": .string(action), "photoId": .optional(id)])
            }
        }
    }
}

private struct MoveMenu: View {
    var data: AlbumDetail
    var move: (AlbumSection?) -> Void
    var body: some View {
        Menu("Move to Section", systemImage: "rectangle.stack") {
            ForEach(data.sections) { section in Button(section.title) { move(section) } }
            Divider()
            Button("No Section") { move(nil) }
        }
    }
}

private struct SelectionActions: View {
    var data: AlbumDetail
    var model: PhotoManager
    @Environment(AppModel.self) private var app

    private var ids: [Int] { model.selected.sorted() }

    var body: some View {
        Group {
            if !data.sections.isEmpty { MoveMenu(data: data) { section in Task { await model.move(ids, to: section, in: data, app: app) } } }
            if !data.tags.isEmpty {
                Menu("Tags", systemImage: "tag") {
                    Menu("Add Tag") { ForEach(data.tags) { tag in Button(tag.name) { apply(tag, true) } } }
                    Menu("Remove Tag") { ForEach(data.tags) { tag in Button(tag.name) { apply(tag, false) } } }
                }
            }
            Spacer()
            Button("Delete", systemImage: "trash", role: .destructive) {
                Task { await model.delete(ids, names: nil, in: data, app: app) }
            }
        }
        .disabled(model.selected.isEmpty)
    }

    private func apply(_ tag: Tag, _ applied: Bool) {
        Task { await model.tag(ids, tag, applied: applied, in: data, app: app) }
    }
}

// MARK: The top of the page

private struct AlbumHeader: View {
    var data: AlbumDetail
    var edit: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette

    private var album: AlbumDetail.Info { data.album }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .top, spacing: 16) {
                PhotoTile(image: data.photos.first { $0.id == album.effectiveCoverId }?.image, corner: 14).frame(width: 104)
                VStack(alignment: .leading, spacing: 6) {
                    Text(album.albumDate.map(Format.longDay) ?? "Created \(Format.shortDay(album.createdAt))")
                        .font(.footnote).foregroundStyle(palette.muted)
                    Text(album.title).font(.heading(28, relativeTo: .title)).accessibilityAddTraits(.isHeader)
                    FlowLayout(spacing: 6) {
                        Badge(album.isPublic ? "Public" : "Private", album.isPublic ? .success : .plain)
                        if album.isPublic, !album.listed { Badge("Unlisted") }
                        if album.hasPassword { Badge("Password") }
                        if album.expired { Badge("Expired", .warning) }
                        if app.has(.jobs) {
                            ForEach(data.bookings) { job in
                                Button { router.push(.job(job.id)) } label: { Badge(job.title, .tint) }.buttonStyle(.plain)
                            }
                        }
                    }
                }
            }
            HStack {
                figure("Photos", Format.number(data.stats.count))
                figure("Size", Format.bytes(data.stats.bytes))
                figure("Views", Format.number(album.views))
                figure("Downloads", Format.number(album.photoDownloads + album.albumDownloads))
            }
            ForEach(notes, id: \.text) { note in
                VStack(alignment: .leading, spacing: 8) {
                    Notice(note.text, kind: note.isWarning ? .warning : .info)
                    if let label = note.action { Button(label, action: note.run).font(.subheadline).padding(.leading, 14) }
                }
            }
            if let url = app.api?.page("/\(album.slug)") {
                HStack(spacing: 10) {
                    ShareLink(item: url) { Label("Share", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity) }
                    Button { router.push(.gallery(slug: album.slug, preview: false)) } label: {
                        Label("Open", systemImage: "photo.stack").frame(maxWidth: .infinity)
                    }
                    Button { router.push(.gallery(slug: album.slug, preview: true)) } label: {
                        Label("Preview", systemImage: "eye").frame(maxWidth: .infinity)
                    }
                    .accessibilityLabel("Preview as a visitor")
                }
                .buttonStyle(.glass)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            }
        }
    }

    private func figure(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(palette.muted)
            Text(value).font(.heading(19, relativeTo: .headline)).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private struct Note {
        var text: String
        var isWarning = false
        var action: String?
        var run: () -> Void = {}
    }

    private var notes: [Note] {
        var notes: [Note] = []
        if album.expired {
            notes.append(
                Note(
                    text: "Expired on \(Format.dateTime(album.expiresAt)). Visitors can no longer open it.", isWarning: true,
                    action: "Change Expiry", run: edit))
        } else if let label = Format.expiry(album.expiresAt) {
            notes.append(Note(text: "\(label), on \(Format.dateTime(album.expiresAt)).", action: "Change Expiry", run: edit))
        }
        if !album.isPublic {
            notes.append(
                Note(text: "Private. Only you can open it until it’s made public.", isWarning: true, action: "Make Public") {
                    Task {
                        await app.perform("Album is now public") {
                            try await $0.post("albums/\(album.id)", ["action": "set-public", "isPublic": true])
                        }
                    }
                })
        }
        if !data.photos.isEmpty, album.coverPhotoId == nil || album.coverPhotoId != album.effectiveCoverId {
            notes.append(Note(text: "No cover chosen, so the first photo stands in. Hold any photo to pick one."))
        }
        return notes
    }
}

/// Wraps its children onto as many lines as they need.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = rows(proposal.width ?? .infinity, subviews)
        return CGSize(
            width: rows.map(\.width).max() ?? 0, height: rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(bounds.width, subviews) {
            var x = bounds.minX
            for index in row.items {
                let size = subviews[index].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
                subviews[index].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row {
        var items: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func rows(_ width: CGFloat, _ subviews: Subviews) -> [Row] {
        var rows = [Row()]
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(ProposedViewSize(width: width == .infinity ? nil : width, height: nil))
            let gap = rows[rows.count - 1].items.isEmpty ? 0 : spacing
            // Half a point of give: it's placed in its own width, rounded to the screen's pixels.
            if rows[rows.count - 1].width + gap + size.width > width + 0.5, !rows[rows.count - 1].items.isEmpty { rows.append(Row()) }
            let isFirst = rows[rows.count - 1].items.isEmpty
            rows[rows.count - 1].items.append(index)
            rows[rows.count - 1].width += (isFirst ? 0 : spacing) + size.width
            rows[rows.count - 1].height = max(rows[rows.count - 1].height, size.height)
        }
        return rows
    }
}

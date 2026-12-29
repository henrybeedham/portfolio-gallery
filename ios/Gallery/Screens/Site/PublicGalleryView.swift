import SwiftUI

/// A gallery as visitors see it. With `preview` it's exactly theirs, password and expiry included;
/// without, the owner is let in.
struct PublicGalleryView: View {
    var slug: String
    var preview: Bool
    @State private var view = GalleryQuery()
    @Environment(AppModel.self) private var app

    var body: some View {
        ResourceView("galleries/\(slug)\(view.text(preview: preview))", as: Gallery.self) { data in
            SitePage(theme: data.theme.id, scheme: data.theme.scheme) {
                switch data.status {
                case "ok": GalleryContent(data: data, preview: preview, query: $view)
                case "locked": PasswordGate(slug: slug, title: data.album.title)
                default: ExpiredNotice(data: data)
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { if let api = app.api { ShareLink(item: api.page("/\(slug)")) } }
        }
    }
}

struct GalleryQuery: Hashable {
    var tag: Int?
    var sort: String?
    var seed: Int?

    func text(preview: Bool, _ extra: [String: String] = [:]) -> String {
        var items = extra.map { "\($0.key)=\($0.value)" }.sorted()
        if preview { items.append("preview=1") }
        if let tag { items.append("tag=\(tag)") }
        if let sort { items.append("sort=\(sort)") }
        if let seed { items.append("seed=\(seed)") }
        return items.isEmpty ? "" : "?" + items.joined(separator: "&")
    }
}

private struct PasswordGate: View {
    var slug: String
    var title: String
    @State private var password = ""
    @State private var problem: String?
    @State private var isWorking = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Image(systemName: "lock").font(.title2).foregroundStyle(palette.muted)
                Text("Private gallery").font(.footnote).foregroundStyle(palette.muted)
                Text(title).font(.heading(32, relativeTo: .title)).multilineTextAlignment(.center)
                SecureField("Password", text: $password)
                    .submitLabel(.go).onSubmit(unlock)
                    .padding(14).background(palette.card, in: .rect(cornerRadius: 12))
                if let problem { Notice(problem, kind: .danger) }
                Button(action: unlock) { Text("View Gallery").foregroundStyle(password.isEmpty ? palette.subtle : palette.onTint).frame(maxWidth: .infinity) }
                    .buttonStyle(.glassProminent).controlSize(.large).disabled(password.isEmpty || isWorking)
            }
            .frame(maxWidth: 380)
            .padding(28)
            .padding(.top, 60)
            .frame(maxWidth: .infinity)
        }
        .background(palette.background)
    }

    private func unlock() {
        guard let api = app.api, !password.isEmpty else { return }
        isWorking = true
        problem = nil
        Task {
            defer { isWorking = false }
            do {
                try await api.post("galleries/\(slug)", ["password": .string(password)])
                app.changed()
            } catch {
                problem = error.localizedDescription
            }
        }
    }
}

private struct ExpiredNotice: View {
    var data: Gallery
    @Environment(\.palette) private var palette

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Image(systemName: "clock").font(.title2).foregroundStyle(palette.muted)
                Text("Gallery unavailable").font(.footnote).foregroundStyle(palette.muted)
                Text(data.album.title).font(.heading(32, relativeTo: .title)).multilineTextAlignment(.center)
                Text(
                    "This gallery expired\(data.album.expiresAt.map { " on \(Format.dateTime($0))" } ?? "") and is no longer available to view or download."
                )
                .multilineTextAlignment(.center)
                if let contact = data.contact, !contact.email.isEmpty || !contact.phone.isEmpty {
                    Text("If you still need access to these photos, please get in touch.").multilineTextAlignment(.center)
                    ContactLinks(email: contact.email, phone: contact.phone)
                }
            }
            .frame(maxWidth: 420)
            .padding(28)
            .padding(.top, 60)
            .frame(maxWidth: .infinity)
        }
        .background(palette.background)
    }
}

private struct GalleryContent: View {
    var data: Gallery
    var preview: Bool
    @Binding var query: GalleryQuery
    @State private var photos: [Photo]
    @State private var total: Int
    @State private var isLoading = false
    @State private var loadFailed = false
    /// Sections opened or closed, away from how the album starts them.
    @State private var toggled: Set<Int> = []
    @State private var selected: Set<Int>?
    @State private var viewing: Photo?
    @State private var file: SharedFile?
    @State private var fetched: Double?
    @State private var scrolled: String?
    @Namespace private var zoom
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.horizontalSizeClass) private var width

    private static let page = 48

    init(data: Gallery, preview: Bool, query: Binding<GalleryQuery>) {
        self.data = data
        self.preview = preview
        _query = query
        _photos = State(initialValue: data.photos ?? [])
        _total = State(initialValue: data.total ?? 0)
    }

    private struct Group: Identifiable {
        var section: ViewSection?
        var count: Int
        var start: Int
        var photos: [Photo]
        var id: String { section.map { "section-\($0.id)" } ?? "loose" }
    }

    private var sections: [ViewSection] { data.sections ?? [] }
    /// Everything in one section looks like no sections.
    private var isSectioned: Bool { sections.count > 1 || (sections.count == 1 && sections[0].count < (data.total ?? 0)) }
    private var groups: [Group] {
        guard isSectioned else { return [Group(section: nil, count: total, start: 0, photos: photos)] }
        let ids = Set(sections.map(\.id))
        let inSections = sections.map(\.count).reduce(0, +)
        let loose = total > inSections
            ? [Group(section: nil, count: total - inSections, start: 0, photos: photos.filter { !ids.contains($0.section ?? -1) })] : []
        return loose + sections.map { section in
            Group(section: section, count: section.count, start: section.start, photos: photos.filter { $0.section == section.id })
        }
    }
    private func isOpen(_ id: Int) -> Bool { data.album.sectionsCollapsed == toggled.contains(id) }

    var body: some View {
        ScrollViewReader { reader in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 24, pinnedViews: []) {
                    header
                    if let tags = data.tags, !tags.isEmpty {
                        FilterBar(
                            options: [.init(value: Int?.none, label: "All")] + tags.map { .init(value: Int?.some($0.id), label: $0.name) },
                            selection: Binding { query.tag } set: { query.tag = $0 })
                    }
                    if photos.isEmpty {
                        ContentUnavailableView(
                            data.view?.tag == nil ? "There are no photos in this gallery yet." : "No photos have this tag yet.",
                            systemImage: "photo.on.rectangle")
                    }
                    let groups = groups
                    let target = groups.first { ($0.section.map { isOpen($0.id) } ?? true) && $0.photos.count < $0.count }
                    ForEach(groups) { group in
                        if let section = group.section { heading(section) }
                        if let section = group.section, !isOpen(section.id) {
                            previews(section)
                        } else {
                            PhotoWall(photos: group.photos, layout: data.album.layout, selected: selected, open: tapped, zoom: zoom)
                            if group.id == target?.id { loader(group) }
                        }
                    }
                    if photos.count >= total, !isSectioned, total > 0 {
                        Text(total == 1 ? "That’s the only photo" : "You’ve seen all \(Format.number(total)) photos")
                            .font(.footnote).foregroundStyle(palette.muted).frame(maxWidth: .infinity)
                    }
                }
                .padding(.horizontal, width == .compact ? 16 : 32)
                .padding(.bottom, 80)
                .frame(maxWidth: 1440)
                .frame(maxWidth: .infinity)
            }
            .background(palette.background)
            .toolbar { tools(reader) }
        }
        .overlay(alignment: .bottom) { if let fetched { DownloadBar(progress: fetched).padding() } }
        .fullScreenCover(item: $viewing) { photo in
            PhotoViewer(photos: photos, onNearEnd: { Task { await loadMore() } }, current: photo.id) { photo in
                if let api = app.api {
                    Button("Copy Link", systemImage: "link") {
                        UIPasteboard.general.string = api.page("/\(data.album.slug)/photo/\(photo.id)").absoluteString
                        Toast.show("Link copied")
                    }
                }
            }
            .navigationTransition(.zoom(sourceID: photo.id, in: zoom))
        }
        .sheet(item: $file) { ShareSheet(items: [$0.url]) }
    }

    // MARK: Top

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(data.album.title).font(.heading(width == .compact ? 36 : 48, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
            Text(
                Format.list(
                    data.album.albumDate.map(Format.longDay), Format.plural(data.albumCount ?? 0, "photo"),
                    data.album.expiresAt.map { data.expired ? "Expired \(Format.dateTime($0))" : "Available until \(Format.dateTime($0))" },
                    data.expired ? nil : Format.expiry(data.album.expiresAt))
            )
            .font(.subheadline).foregroundStyle(palette.muted)
            if let html = data.descriptionHtml, !html.isEmpty { Text(RichText.text(html)) }
            if !preview {
                HStack {
                    if data.expired { Badge("Expired", .danger) }
                    if !data.album.isPublic { Badge("Private", .warning) }
                    Button("Preview as a Visitor", systemImage: "eye") { router.push(.gallery(slug: data.album.slug, preview: true)) }
                        .font(.footnote)
                }
            }
        }
        .padding(.top, data.background == nil ? 20 : 90)
        .padding(.bottom, data.background == nil ? 0 : 20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            if let background = data.background {
                PhotoImage(image: background, size: .medium)
                    .blur(radius: 24)
                    .overlay(palette.background.opacity(0.55))
                    .mask(LinearGradient(colors: [.black, .black, .clear], startPoint: .top, endPoint: .bottom))
                    .padding(.horizontal, -60)
                    .accessibilityHidden(true)
            }
        }
    }

    @ToolbarContentBuilder private func tools(_ reader: ScrollViewProxy) -> some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            if selected != nil {
                Button("Done") { selected = nil }
            } else {
                Menu("Gallery", systemImage: "ellipsis") {
                    if isSectioned {
                        Menu("Go to Section", systemImage: "list.bullet") {
                            ForEach(sections) { section in
                                Button("\(section.title) (\(Format.number(section.count)))") { Task { await jump(to: section, reader) } }
                            }
                        }
                    }
                    Picker("Sort", selection: Binding { query.sort ?? data.view?.sort ?? "oldest" } set: { sort in
                        query.sort = sort
                        query.seed = sort == "random" ? Int.random(in: 1...2_000_000_000) : nil
                    }) {
                        Text("Oldest first").tag("oldest")
                        Text("Newest first").tag("newest")
                        Text("Random").tag("random")
                    }
                    .pickerStyle(.menu)
                    Button("Select Photos", systemImage: "checkmark.circle") { selected = [] }
                    Button("Download All", systemImage: "arrow.down.circle") { download("") }
                }
            }
        }
        if let selected {
            ToolbarItemGroup(placement: .bottomBar) {
                Button("Select All") { selectAll() }
                Spacer()
                Text("\(Format.number(selected.count)) selected").monospacedDigit().fixedSize()
                Spacer()
                Button("Download", systemImage: "arrow.down.circle") {
                    download("?ids=\(selected.sorted().map(String.init).joined(separator: ","))")
                }
                .disabled(selected.isEmpty)
            }
        }
    }

    // MARK: Sections

    private func heading(_ section: ViewSection) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Button { withAnimation(.smooth) { toggle(section.id) } } label: {
                    HStack(alignment: .firstTextBaseline) {
                        Text(section.title).font(.heading(26, relativeTo: .title2)).multilineTextAlignment(.leading)
                        Image(systemName: "chevron.down").font(.footnote).rotationEffect(.degrees(isOpen(section.id) ? 0 : -90))
                            .foregroundStyle(palette.muted)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityHint(isOpen(section.id) ? "Closes the section" : "Opens the section")
                Spacer()
                Button("Download \(section.title)", systemImage: "arrow.down.circle") { download("?section=\(section.id)") }.labelStyle(.iconOnly)
            }
            Text(Format.plural(section.count, "photo")).font(.footnote).foregroundStyle(palette.muted)
            if !section.description.isEmpty { Text(section.description).foregroundStyle(palette.muted) }
        }
        .padding(.top, 16)
        .id("section-\(section.id)")
    }

    private func previews(_ section: ViewSection) -> some View {
        Button { withAnimation(.smooth) { open(section.id) } } label: {
            HStack(spacing: 6) {
                ForEach(section.preview.prefix(width == .compact ? 4 : 6)) { photo in
                    PhotoTile(image: photo.image, placeholder: photo.placeholder, corner: 6).frame(maxWidth: 96)
                }
                Text("View all").font(.footnote).padding(.leading, 6)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("View all of \(section.title)")
    }

    private func toggle(_ id: Int) { if toggled.remove(id) == nil { toggled.insert(id) } }
    private func open(_ id: Int) { if !isOpen(id) { toggle(id) } }

    /// Photos arrive in order, so everything before the section is loaded first.
    private func jump(to section: ViewSection, _ reader: ScrollViewProxy) async {
        open(section.id)
        let target = section.start + min(section.count, Self.page)
        while photos.count < target, photos.count < total {
            let before = photos.count
            await loadMore(min(200, target - photos.count))
            if photos.count == before { break }
        }
        withAnimation(.smooth) { reader.scrollTo("section-\(section.id)", anchor: .top) }
    }

    // MARK: Photos

    private func tapped(_ photo: Photo) {
        guard var chosen = selected else {
            viewing = photo
            return
        }
        if chosen.remove(photo.id) == nil { chosen.insert(photo.id) }
        selected = chosen
    }

    @ViewBuilder private func loader(_ group: Group) -> some View {
        VStack(spacing: 8) {
            if loadFailed {
                Button("Try Again") { Task { await loadMore() } }.buttonStyle(.glass)
            } else {
                ProgressView()
            }
            Text("Showing \(Format.number(group.photos.count)) of \(Format.number(group.count))").font(.footnote).foregroundStyle(palette.muted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
        .id("loader-\(photos.count)")
        // Skips past closed sections before the one being filled.
        .onAppear { Task { await loadMore(min(200, max(Self.page, group.start + group.photos.count + Self.page - photos.count))) } }
    }

    private struct More: Decodable {
        var photos: [Photo]
        var total: Int
    }

    private var current: GalleryQuery {
        // A shuffle keeps its seed, so the next page follows on from this one.
        GalleryQuery(tag: data.view?.tag, sort: data.view?.sort, seed: data.view?.seed)
    }

    private func loadMore(_ limit: Int = GalleryContent.page) async {
        guard let api = app.api, !isLoading, photos.count < total else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            let more = try await api.get(
                "galleries/\(data.album.slug)/photos"
                    + current.text(preview: preview, ["offset": String(photos.count), "limit": String(limit)]), as: More.self)
            let known = Set(photos.map(\.id))
            photos += more.photos.filter { !known.contains($0.id) }
            total = more.total
            loadFailed = false
        } catch {
            loadFailed = true
        }
    }

    private func selectAll() {
        struct Answer: Decodable { var ids: [Int] }
        guard let api = app.api else { return }
        Task {
            do {
                let answer = try await api.get(
                    "galleries/\(data.album.slug)/photos" + current.text(preview: preview, ["ids": "1"]), as: Answer.self)
                selected = Set(answer.ids)
            } catch {
                app.failed(error)
            }
        }
    }

    private func download(_ query: String) {
        guard let api = app.api, fetched == nil else { return }
        fetched = 0
        Task {
            defer { fetched = nil }
            do {
                file = SharedFile(
                    url: try await api.download("galleries/\(data.album.slug)/download\(query)", as: "\(data.album.title).zip") { done in
                        Task { @MainActor in if fetched != nil { fetched = done } }
                    })
                selected = nil
            } catch {
                app.failed(error)
            }
        }
    }
}

private struct DownloadBar: View {
    var progress: Double
    var body: some View {
        HStack(spacing: 12) {
            ProgressView(value: progress).frame(width: 120)
            Text(progress > 0 ? "Downloading, \(Int(progress * 100))%" : "Downloading…").font(.footnote).monospacedDigit()
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .glassEffect(.regular, in: .capsule)
    }
}

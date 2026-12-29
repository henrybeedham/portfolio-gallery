import SwiftUI

struct AlbumsView: View {
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @AppStorage("galleries-grid") private var isGrid = false
    @State private var query = ""
    @State private var filter = Filter.all

    enum Filter: String, CaseIterable {
        case all, `public`, `private`, password, expired

        func matches(_ album: AlbumSummary) -> Bool {
            switch self {
            case .all: true
            case .public: album.isPublic
            case .private: !album.isPublic
            case .password: album.locked
            case .expired: album.expired
            }
        }
    }

    var body: some View {
        ResourceView("albums", as: AlbumList.self) { data in
            let matching = data.albums.filter { Format.matches(query, $0.title, $0.slug) }
            let shown = matching.filter(filter.matches)
            let options = Filter.allCases.map { filter in
                FilterBar<Filter>.Option(value: filter, label: filter.rawValue.capitalized, count: matching.filter(filter.matches).count)
            }
            Group {
                if isGrid { grid(shown, options, isEmpty: data.albums.isEmpty) } else { list(shown, options, isEmpty: data.albums.isEmpty) }
            }
            .searchable(text: $query, prompt: "Title or address")
        }
        .navigationTitle("Galleries")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button(isGrid ? "Show as List" : "Show as Grid", systemImage: isGrid ? "list.bullet" : "square.grid.2x2") { isGrid.toggle() }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("New Album", systemImage: "plus") { router.editor = .newAlbum(job: nil) }
            }
        }
        .onChange(of: router.filters[.albums], initial: true) { _, wanted in
            if let wanted = wanted.flatMap(Filter.init(rawValue:)) { filter = wanted }
            router.filters[.albums] = nil
        }
    }

    private func list(_ albums: [AlbumSummary], _ options: [FilterBar<Filter>.Option], isEmpty: Bool) -> some View {
        ThemedList {
            FilterRow(options: options, selection: $filter)
            if albums.isEmpty { empty(isEmpty) }
            ForEach(albums) { album in
                NavigationLink(value: Route.album(album.id)) {
                    HStack(spacing: 14) {
                        PhotoTile(image: album.cover, size: .small, corner: 10).frame(width: 64)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(album.title).font(.heading(18, relativeTo: .headline))
                            Text("/\(album.slug) · \(Format.plural(album.count ?? 0, "photo"))")
                                .font(.footnote).foregroundStyle(palette.muted).lineLimit(1)
                            AlbumBadges(album: album)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .contextMenu { menu(album) }
                .swipeActions {
                    Button("Delete", systemImage: "trash") { remove(album) }.tint(.red)
                    Button("View", systemImage: "eye") { router.push(.gallery(slug: album.slug, preview: false)) }.tint(palette.tint)
                }
            }
        }
    }

    private func grid(_ albums: [AlbumSummary], _ options: [FilterBar<Filter>.Option], isEmpty: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                FilterBar(options: options, selection: $filter)
                if albums.isEmpty { empty(isEmpty) }
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 160, maximum: 280), spacing: 16, alignment: .top)], spacing: 24) {
                    ForEach(albums) { album in
                        NavigationLink(value: Route.album(album.id)) {
                            VStack(alignment: .leading, spacing: 6) {
                                PhotoTile(image: album.cover, corner: 14)
                                Text(album.title).font(.heading(17, relativeTo: .headline)).foregroundStyle(palette.text)
                                Text(Format.plural(album.count ?? 0, "photo")).font(.footnote).foregroundStyle(palette.muted)
                                AlbumBadges(album: album)
                            }
                            .multilineTextAlignment(.leading)
                        }
                        .buttonStyle(.plain)
                        .contextMenu { menu(album) }
                    }
                }
            }
            .padding(20)
        }
    }

    @ViewBuilder private func empty(_ none: Bool) -> some View {
        if none {
            EmptyRow(title: "No Albums Yet", message: "Make one, then send it your photos.", icon: "photo.on.rectangle.angled")
        } else {
            EmptyRow(
                title: "Nothing Here",
                message: query.isEmpty ? "No galleries match “\(filter.rawValue.capitalized)”." : "No galleries match “\(query)”.",
                icon: "magnifyingglass")
        }
    }

    @ViewBuilder private func menu(_ album: AlbumSummary) -> some View {
        Button("View Gallery", systemImage: "eye") { router.push(.gallery(slug: album.slug, preview: false)) }
        if let url = app.api?.page("/\(album.slug)") {
            CopyButton(title: "Copy Link", text: url.absoluteString, done: "Link copied")
            ShareLink(item: url)
        }
        Button("Delete Album", systemImage: "trash", role: .destructive) { remove(album) }
    }

    private func remove(_ album: AlbumSummary) {
        Task { _ = await app.deleteAlbum(id: album.id, title: album.title, count: album.count ?? 0) }
    }
}

struct AlbumBadges: View {
    var album: AlbumSummary
    var body: some View {
        FlowLayout(spacing: 6) {
            Badge(album.isPublic ? "Public" : "Private", album.isPublic ? .success : .plain)
            if album.expired { Badge("Expired", .warning) }
            if album.locked { Badge("Password") }
            if album.isFeatured { Badge("Featured", .tint) } else if album.showOnHome { Badge("Homepage") }
        }
    }
}

extension AppModel {
    func deleteAlbum(id: Int, title: String, count: Int) async -> Bool {
        guard
            await Confirm.ask(
                "Delete “\(title)”?",
                "This permanently deletes the album and all \(Format.plural(count, "photo")), including the original files. This can’t be undone.",
                action: "Delete Album")
        else { return false }
        return await perform("Deleted “\(title)”") { try await $0.delete("albums/\(id)") }
    }
}

struct NewAlbumSheet: View {
    var jobId: Int?
    var body: some View {
        // Its own resource: a new album's starting point is never kept.
        ResourceView("albums/new\(jobId.map { "?job=\($0)" } ?? "")", as: NewAlbum.self) { data in
            AlbumFormSheet(new: data)
        }
    }
}

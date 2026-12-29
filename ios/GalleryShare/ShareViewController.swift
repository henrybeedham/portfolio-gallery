import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// “Add to Gallery” in the share sheet: choose an album, and the photos go straight to it.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        FontStore.restore()
        let model = ShareModel(items: (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] })
        let host = UIHostingController(
            rootView: ShareView(model: model) { [weak self] finished in
                guard let context = self?.extensionContext else { return }
                if finished { context.completeRequest(returningItems: nil) } else { context.cancelRequest(withError: CancellationError()) }
            })
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
    }
}

@MainActor @Observable
final class ShareModel {
    enum Stage: Equatable {
        case loading
        case signedOut
        case failed(String)
        case choosing
        case sending
        case done
    }

    private(set) var stage = Stage.loading
    private(set) var albums: [AlbumSummary] = []
    private(set) var sections: [AlbumSection] = []
    private(set) var done = 0
    private(set) var problems: [String] = []
    private var partial = 0.0
    private var work: Task<Void, Never>?
    let items: [NSItemProvider]
    let palette: Palette
    let scheme: ColorScheme?
    let siteTitle: String
    private let api: API?

    var album: Int? {
        didSet {
            guard album != oldValue else { return }
            section = nil
            sections = []
            if let album { Task { await loadSections(album) } }
        }
    }
    var section: Int?

    private static let lastAlbum = "share-album"

    init(items: [NSItemProvider]) {
        self.items = items.filter { Self.type(of: $0) != nil }
        let account = SiteAccount.load()
        api = account.map(API.init)
        let session = OfflineStore.shared.load("session").flatMap { try? API.decode($0.data) as SiteSession }
        siteTitle = session?.title ?? account?.title ?? "Gallery"
        palette = session.flatMap { $0.appearance.theme($0.appearance.admin.theme) }.map(Palette.init) ?? .standard
        scheme = session?.appearance.admin.scheme == "light" ? .light : session?.appearance.admin.scheme == "dark" ? .dark : nil
    }

    var count: Int { items.count }
    var progress: Double { count == 0 ? 1 : min(1, (Double(done) + partial) / Double(count)) }
    var albumTitle: String { albums.first { $0.id == album }?.title ?? "" }

    func load() async {
        guard let api else { return stage = .signedOut }
        guard !items.isEmpty else { return stage = .failed(UploadFile.refusal) }
        stage = .loading
        do {
            albums = try await api.get("albums", as: AlbumList.self).albums
            let last = AppGroup.defaults.integer(forKey: Self.lastAlbum)
            album = albums.contains { $0.id == last } ? last : albums.first?.id
            stage = .choosing
        } catch APIError.signedOut {
            stage = .signedOut
        } catch {
            stage = .failed(error.localizedDescription)
        }
    }

    private func loadSections(_ id: Int) async {
        guard let api, let detail = try? await api.get("albums/\(id)", as: AlbumDetail.self), id == album else { return }
        sections = detail.sections
    }

    func send() {
        guard let api, let album else { return }
        AppGroup.defaults.set(album, forKey: Self.lastAlbum)
        stage = .sending
        let uploader = Uploader(api: api, albumId: album, sectionId: section)
        work = Task {
            // One at a time: a share extension is only allowed a little memory.
            for item in items {
                if Task.isCancelled { return }
                partial = 0
                do {
                    let file = try await Self.file(from: item)
                    defer { file.discard() }
                    try await uploader.send(file) { sent in
                        Task { @MainActor in self.partial = min(1, Double(sent) / Double(max(file.size, 1))) }
                    }
                } catch {
                    if Task.isCancelled { return }
                    problems.append(error.localizedDescription)
                }
                partial = 0
                done += 1
            }
            stage = .done
        }
    }

    func stop() { work?.cancel() }

    private static func type(of item: NSItemProvider) -> UTType? {
        [UTType.movie, .image].first { item.hasItemConformingToTypeIdentifier($0.identifier) }
    }

    private static func file(from item: NSItemProvider) async throws -> UploadFile {
        guard let type = type(of: item) else { throw UploadProblem(message: UploadFile.refusal) }
        let suggested = item.suggestedName
        return try await withCheckedThrowingContinuation { next in
            _ = item.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
                next.resume(
                    with: Result {
                        guard let url else { throw error ?? UploadProblem(message: "A photo couldn’t be read.") }
                        // The file is only there until this returns, so it's copied now.
                        return try UploadFile.prepare(url, named: name(url, suggested))
                    })
            }
        }
    }

    /// The photo's own name with the file's extension; the file's name can be a made-up one.
    nonisolated static func name(_ url: URL, _ suggested: String?) -> String {
        guard let suggested, !suggested.isEmpty else { return url.lastPathComponent }
        let type = url.pathExtension
        let base = suggested.replacingOccurrences(of: "/", with: "-")
        return (base as NSString).pathExtension.lowercased() == type.lowercased() ? base : "\(base).\(type)"
    }
}

struct ShareView: View {
    @Bindable var model: ShareModel
    var close: (_ finished: Bool) -> Void
    @State private var query = ""

    private var palette: Palette { model.palette }

    var body: some View {
        NavigationStack {
            content
                .foregroundStyle(palette.text)
                .background(palette.background)
                .navigationTitle(model.siteTitle)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        if model.stage == .sending {
                            Button("Stop") { model.stop(); close(false) }
                        } else if model.stage != .done {
                            Button("Cancel") { close(false) }
                        }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        if model.stage == .choosing {
                            Button("Add") { model.send() }.disabled(model.album == nil)
                        } else if model.stage == .done {
                            Button("Done") { close(true) }
                        }
                    }
                }
        }
        .tint(palette.tint)
        .preferredColorScheme(model.scheme)
        .task { await model.load() }
        // Dragging the sheet away would stop an upload without asking.
        .interactiveDismissDisabled(model.stage == .sending)
    }

    @ViewBuilder private var content: some View {
        switch model.stage {
        case .loading: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        case .signedOut: message("Not Signed In", "Open Gallery and sign in to your site, then share these again.", "person.crop.circle")
        case .failed(let problem):
            VStack(spacing: 16) {
                message("Something Went Wrong", problem, "exclamationmark.triangle")
                if model.count > 0 { Button("Try Again") { Task { await model.load() } }.buttonStyle(.glass).padding(.bottom, 40) }
            }
        case .choosing: chooser
        case .sending: sending
        case .done: finished
        }
    }

    private func message(_ title: String, _ text: String, _ icon: String) -> some View {
        ContentUnavailableView {
            Label { Text(title).font(.heading(22)) } icon: { Image(systemName: icon).foregroundStyle(palette.muted) }
        } description: {
            Text(text).foregroundStyle(palette.muted)
        }
    }

    private var chooser: some View {
        List {
            Section {
                Text("Adding \(Format.plural(model.count, "file")). HEIC and RAW photos are sent as JPEGs.")
                    .font(.footnote).foregroundStyle(palette.muted)
            }
            .listRowBackground(Color.clear)
            if !model.sections.isEmpty {
                Section("Section") {
                    Picker("Section", selection: $model.section) {
                        Text("No section").tag(Int?.none)
                        ForEach(model.sections) { Text($0.title).tag(Int?.some($0.id)) }
                    }
                }
                .listRowBackground(palette.card)
            }
            Section("Album") {
                ForEach(model.albums.filter { Format.matches(query, $0.title) }) { album in
                    Button { model.album = album.id } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(album.title).foregroundStyle(palette.text)
                                Text(Format.list(Format.plural(album.count ?? 0, "photo"), album.isPublic ? nil : "Private"))
                                    .font(.footnote).foregroundStyle(palette.muted)
                            }
                            Spacer()
                            if model.album == album.id { Image(systemName: "checkmark").foregroundStyle(palette.tint) }
                        }
                        .contentShape(.rect)
                    }
                    .accessibilityAddTraits(model.album == album.id ? .isSelected : [])
                }
                if model.albums.isEmpty { Text("Make an album in Gallery first.").foregroundStyle(palette.muted) }
            }
            .listRowBackground(palette.card)
        }
        .scrollContentBackground(.hidden)
        .searchable(text: $query, prompt: "Find an album")
    }

    private var sending: some View {
        VStack(spacing: 14) {
            Text("Adding to \(model.albumTitle)").font(.heading(22)).multilineTextAlignment(.center)
            ProgressView(value: model.progress)
            Text("\(min(model.done + 1, model.count)) of \(model.count)").font(.footnote).monospacedDigit().foregroundStyle(palette.muted)
            Text("Keep this open until it’s finished.").font(.footnote).foregroundStyle(palette.muted)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var finished: some View {
        VStack(spacing: 14) {
            let sent = model.count - model.problems.count
            Image(systemName: model.problems.isEmpty ? "checkmark.circle" : "exclamationmark.triangle")
                .font(.system(size: 40, weight: .light))
                .foregroundStyle(model.problems.isEmpty ? palette.success : palette.warning)
            Text("Added \(Format.plural(sent, "file")) to \(model.albumTitle)").font(.heading(22)).multilineTextAlignment(.center)
            ForEach(Array(model.problems.prefix(5).enumerated()), id: \.offset) { _, problem in
                Text(problem).font(.footnote).foregroundStyle(palette.danger)
            }
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

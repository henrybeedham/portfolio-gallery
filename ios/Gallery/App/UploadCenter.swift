import PhotosUI
import SwiftUI

/// Files on their way to albums. It carries on while you look at something else, and for as long as
/// iOS allows once the app is in the background.
@MainActor @Observable
final class UploadCenter {
    static let shared = UploadCenter()

    enum Source {
        case picked(PhotosPickerItem)
        case file(URL)
    }

    @Observable @MainActor
    final class Batch: Identifiable {
        let id = UUID()
        let albumId: Int
        let title: String
        fileprivate(set) var total: Int
        fileprivate(set) var done = 0
        fileprivate(set) var problems: [String] = []
        /// How far the files on their way now have got, 0 to 1 each.
        fileprivate var partial: [UUID: Double] = [:]
        fileprivate(set) var isRunning = true
        fileprivate var work: Task<Void, Never>?

        var progress: Double { total == 0 ? 1 : (Double(done) + partial.values.reduce(0, +)) / Double(total) }

        fileprivate init(albumId: Int, title: String, total: Int) {
            self.albumId = albumId
            self.title = title
            self.total = total
        }

        func cancel() { work?.cancel() }
    }

    private(set) var batches: [Batch] = []
    private var background = UIBackgroundTaskIdentifier.invalid
    private static let atOnce = 3

    func batch(for albumId: Int) -> Batch? { batches.last { $0.albumId == albumId } }

    func send(_ sources: [Source], to albumId: Int, title: String, section: Int?, app: AppModel) {
        guard let api = app.api, !sources.isEmpty else { return }
        let batch = Batch(albumId: albumId, title: title, total: sources.count)
        batches.append(batch)
        stayAwake()
        let uploader = Uploader(api: api, albumId: albumId, sectionId: section)
        batch.work = Task {
            var queue = sources[...]
            await withTaskGroup(of: Void.self) { group in
                func next() {
                    guard !Task.isCancelled, let source = queue.popFirst() else { return }
                    group.addTask { await self.upload(source, uploader, batch) }
                }
                for _ in 0..<Self.atOnce { next() }
                while await group.next() != nil { next() }
            }
            finish(batch, wasCancelled: Task.isCancelled, app: app)
        }
    }

    private func upload(_ source: Source, _ uploader: Uploader, _ batch: Batch) async {
        let key = UUID()
        do {
            let file = try await Self.prepare(source)
            defer { file.discard() }
            batch.partial[key] = 0
            try await uploader.send(file) { sent in
                Task { @MainActor in
                    if batch.partial[key] != nil { batch.partial[key] = min(1, Double(sent) / Double(max(file.size, 1))) }
                }
            }
        } catch is CancellationError {
        } catch {
            if (error as? URLError)?.code != .cancelled { batch.problems.append(error.localizedDescription) }
        }
        batch.partial[key] = nil
        batch.done += 1
    }

    private func finish(_ batch: Batch, wasCancelled: Bool, app: AppModel) {
        batch.isRunning = false
        app.changed()
        let sent = batch.done - batch.problems.count
        if wasCancelled {
            Toast.show("Upload stopped")
        } else if batch.problems.isEmpty {
            Toast.show("Uploaded \(Format.plural(sent, "file")) to “\(batch.title)”")
        } else {
            Toast.show("\(Format.plural(batch.problems.count, "upload")) failed", isError: true)
        }
        // One with problems stays, so they can be read.
        if batch.problems.isEmpty { dismiss(batch) }
        stayAwake()
    }

    func dismiss(_ batch: Batch) { batches.removeAll { $0.id == batch.id } }

    private func stayAwake() {
        let isBusy = batches.contains(where: \.isRunning)
        UIApplication.shared.isIdleTimerDisabled = isBusy
        if isBusy, background == .invalid {
            background = UIApplication.shared.beginBackgroundTask(withName: "Uploading photos") {
                // Out of time. A piece that's cut off carries on from where it stopped when the app comes back.
                UIApplication.shared.endBackgroundTask(self.background)
                self.background = .invalid
            }
        } else if !isBusy, background != .invalid {
            UIApplication.shared.endBackgroundTask(background)
            background = .invalid
        }
    }

    @concurrent nonisolated private static func prepare(_ source: Source) async throws -> UploadFile {
        switch source {
        case .file(let url):
            let isScoped = url.startAccessingSecurityScopedResource()
            defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
            return try UploadFile.prepare(url)
        case .picked(let item):
            guard let file = try await item.loadTransferable(type: PickedFile.self) else {
                throw UploadProblem(message: "A photo couldn’t be read from your library.")
            }
            return file.file
        }
    }
}

/// A photo or video from the library, as the file it is there.
struct PickedFile: Transferable {
    var file: UploadFile

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { PickedFile(file: try UploadFile.prepare($0.file)) }
        FileRepresentation(importedContentType: .image) { PickedFile(file: try UploadFile.prepare($0.file)) }
    }
}

/// Progress of the files going to an album.
struct UploadProgressView: View {
    var batch: UploadCenter.Batch
    @Environment(\.palette) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(batch.isRunning ? "Uploading \(min(batch.done + 1, batch.total)) of \(batch.total)" : "\(Format.plural(batch.problems.count, "file")) didn’t upload")
                    .font(.subheadline)
                    .monospacedDigit()
                Spacer()
                if batch.isRunning {
                    Button("Stop") { batch.cancel() }.font(.subheadline)
                } else {
                    Button("Dismiss") { UploadCenter.shared.dismiss(batch) }.font(.subheadline)
                }
            }
            if batch.isRunning { ProgressView(value: batch.progress) }
            ForEach(Array(batch.problems.prefix(5).enumerated()), id: \.offset) { _, problem in
                Text(problem).font(.footnote).foregroundStyle(palette.danger)
            }
            if batch.problems.count > 5 { Text("and \(batch.problems.count - 5) more").font(.footnote).foregroundStyle(palette.muted) }
        }
        .padding(16)
        .background(palette.card, in: .rect(cornerRadius: 16))
    }
}

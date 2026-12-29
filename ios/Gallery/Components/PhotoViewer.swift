import AVKit
import Photos
import SwiftUI

/// Photos full screen, one at a time: swipe between them, pinch to look closer, pull down to close.
struct PhotoViewer<Actions: View>: View {
    var photos: [Photo]
    /// Tags' names and the like, for the details panel.
    var details: (Photo) -> [(String, String)] = { _ in [] }
    var onNearEnd: () -> Void = {}
    @State var current: Int?
    @ViewBuilder var actions: (Photo) -> Actions
    @State private var showsBars = true
    @State private var showsDetails = false
    @State private var isZoomed = false
    @State private var isFetching = false
    @State private var shared: SharedFile?
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    private var index: Int { photos.firstIndex { $0.id == current } ?? 0 }
    private var photo: Photo? { photos.indices.contains(index) ? photos[index] : nil }

    var body: some View {
        NavigationStack {
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    ForEach(photos) { photo in
                        PhotoPage(photo: photo, isCurrent: photo.id == current, isZoomed: $isZoomed) {
                            withAnimation(.easeInOut(duration: 0.2)) { showsBars.toggle() }
                        }
                        .containerRelativeFrame([.horizontal, .vertical])
                        .id(photo.id)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $current)
            .scrollIndicators(.hidden)
            .scrollDisabled(isZoomed)
            .ignoresSafeArea()
            .background(.black)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Close", systemImage: "xmark") { dismiss() }.keyboardShortcut(.cancelAction)
                }
                ToolbarItem(placement: .principal) {
                    Text("\(index + 1) of \(photos.count)").font(.subheadline).monospacedDigit().foregroundStyle(.white)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    if isFetching {
                        ProgressView().tint(.white)
                    } else {
                        Menu("Photo", systemImage: "ellipsis") {
                            Button("Save to Photos", systemImage: "square.and.arrow.down") { fetch { try await Self.saveToLibrary($0) } }
                            Button("Share Original", systemImage: "square.and.arrow.up") { fetch { shared = SharedFile(url: $0) } }
                            Button("Details", systemImage: "info.circle") { showsDetails = true }
                            if let photo { actions(photo) }
                        }
                    }
                }
            }
            .toolbar(showsBars ? .visible : .hidden, for: .navigationBar)
            .overlay(alignment: .bottom) { caption }
        }
        .statusBarHidden(!showsBars)
        .persistentSystemOverlays(showsBars ? .automatic : .hidden)
        .preferredColorScheme(.dark)
        .tint(.white)
        .onChange(of: current) {
            isZoomed = false
            if index >= photos.count - 6 { onNearEnd() }
        }
        .onChange(of: photos.count) { if photos.isEmpty { dismiss() } }
        .background { arrowKeys }
        .sheet(item: $shared) { ShareSheet(items: [$0.url]).presentationDetents([.medium, .large]) }
        .sheet(isPresented: $showsDetails) {
            if let photo {
                PhotoDetails(photo: photo, extra: details(photo)).presentationDetents([.medium, .large])
                    .environment(\.palette, app.palette)
            }
        }
    }

    @ViewBuilder private var caption: some View {
        if showsBars, let photo, !photo.alt.isEmpty, !isZoomed {
            Text(photo.alt)
                .font(.footnote)
                .foregroundStyle(.white.opacity(0.9))
                .multilineTextAlignment(.center)
                .lineLimit(3)
                .shadow(radius: 4)
                .padding(.horizontal, 32)
                .padding(.bottom, photo.isVideo ? 90 : 12)
                .allowsHitTesting(false)
        }
    }

    private var arrowKeys: some View {
        Group {
            Button("Previous Photo") { step(-1) }.keyboardShortcut(.leftArrow, modifiers: [])
            Button("Next Photo") { step(1) }.keyboardShortcut(.rightArrow, modifiers: [])
        }
        .opacity(0)
        .accessibilityHidden(true)
    }

    private func step(_ by: Int) {
        guard photos.indices.contains(index + by) else { return }
        withAnimation(.smooth(duration: 0.3)) { current = photos[index + by].id }
    }

    private func fetch(_ use: @escaping (URL) async throws -> Void) {
        guard let photo, let api = app.api, !isFetching else { return }
        isFetching = true
        Task {
            defer { isFetching = false }
            do {
                try await use(try await API.download(api.media(photo.image, .original), as: photo.name))
            } catch {
                app.failed(error)
            }
        }
    }

    private static func saveToLibrary(_ file: URL) async throws {
        guard await PHPhotoLibrary.requestAuthorization(for: .addOnly) == .authorized else {
            throw UploadProblem(message: "Allow Gallery to add photos in the Settings app, then try again.")
        }
        let isVideo = UploadFile(url: file, name: file.lastPathComponent, size: 0).isVideo
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetCreationRequest.forAsset().addResource(with: isVideo ? .video : .photo, fileURL: file, options: nil)
        }
        Toast.show("Saved to Photos")
    }
}

extension PhotoViewer where Actions == EmptyView {
    init(photos: [Photo], current: Int, onNearEnd: @escaping () -> Void = {}) {
        self.init(photos: photos, onNearEnd: onNearEnd, current: current) { _ in EmptyView() }
    }
}

private struct PhotoPage: View {
    var photo: Photo
    var isCurrent: Bool
    @Binding var isZoomed: Bool
    var onTap: () -> Void
    @State private var full: UIImage?
    @State private var failed = false
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack {
            if photo.isVideo {
                VideoPage(photo: photo, isCurrent: isCurrent)
            } else {
                let quick = full ?? PhotoLoader.inMemory(PhotoLoader.name(photo.image, .medium))
                    ?? PhotoLoader.inMemory(PhotoLoader.name(photo.image, .thumb))
                if let quick {
                    ZoomableImage(image: quick, isZoomed: $isZoomed, onTap: onTap)
                } else if failed {
                    ContentUnavailableView("Couldn’t Load This Photo", systemImage: "wifi.slash")
                } else {
                    ProgressView().tint(.white)
                }
            }
        }
        .accessibilityLabel(photo.alt)
        .accessibilityAddTraits(.isImage)
        .task(id: photo.v) {
            guard !photo.isVideo, let api = app.api else { return }
            do { full = try await PhotoLoader.shared.image(photo.image, .medium, api: api) } catch is CancellationError {
            } catch { failed = true }
        }
    }
}

/// A photo in a scroll view of UIKit's, which zooms where you pinch or double tap.
private struct ZoomableImage: UIViewRepresentable {
    var image: UIImage
    @Binding var isZoomed: Bool
    var onTap: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> ZoomView {
        let view = ZoomView()
        view.delegate = context.coordinator
        let double = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.doubleTapped))
        double.numberOfTapsRequired = 2
        let single = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped))
        single.require(toFail: double)
        view.addGestureRecognizer(double)
        view.addGestureRecognizer(single)
        return view
    }

    func updateUIView(_ view: ZoomView, context: Context) {
        context.coordinator.onTap = onTap
        context.coordinator.onZoom = { zoomed in if zoomed != isZoomed { isZoomed = zoomed } }
        view.show(image)
    }

    @MainActor final class Coordinator: NSObject, UIScrollViewDelegate {
        var onTap: () -> Void = {}
        var onZoom: (Bool) -> Void = { _ in }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { (scrollView as? ZoomView)?.picture }
        func scrollViewDidZoom(_ scrollView: UIScrollView) { (scrollView as? ZoomView)?.centre() }
        func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) { onZoom(scale > 1.01) }

        @objc func tapped() { onTap() }
        @objc func doubleTapped(_ gesture: UITapGestureRecognizer) {
            guard let view = gesture.view as? ZoomView else { return }
            if view.zoomScale > 1.01 {
                view.setZoomScale(1, animated: true)
            } else {
                let point = gesture.location(in: view.picture)
                let size = CGSize(width: view.bounds.width / 2.5, height: view.bounds.height / 2.5)
                view.zoom(
                    to: CGRect(x: point.x - size.width / 2, y: point.y - size.height / 2, width: size.width, height: size.height),
                    animated: true)
            }
        }
    }

    final class ZoomView: UIScrollView {
        let picture = UIImageView()
        private var laidOut = CGSize.zero

        init() {
            super.init(frame: .zero)
            maximumZoomScale = 5
            showsVerticalScrollIndicator = false
            showsHorizontalScrollIndicator = false
            contentInsetAdjustmentBehavior = .never
            picture.contentMode = .scaleAspectFit
            addSubview(picture)
        }
        required init?(coder: NSCoder) { nil }

        func show(_ image: UIImage) {
            guard picture.image !== image else { return }
            let hadShape = picture.image.map { abs($0.size.width / $0.size.height - image.size.width / image.size.height) < 0.02 } ?? false
            picture.image = image
            if !hadShape { laidOut = .zero }
            setNeedsLayout()
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard laidOut != bounds.size, let image = picture.image, bounds.width > 0 else { return }
            laidOut = bounds.size
            zoomScale = 1
            let scale = min(bounds.width / image.size.width, bounds.height / image.size.height)
            picture.frame = CGRect(x: 0, y: 0, width: image.size.width * scale, height: image.size.height * scale)
            contentSize = picture.frame.size
            centre()
        }

        func centre() {
            picture.center = CGPoint(x: max(contentSize.width, bounds.width) / 2, y: max(contentSize.height, bounds.height) / 2)
        }
    }
}

private struct VideoPage: View {
    var photo: Photo
    var isCurrent: Bool
    @State private var player: AVPlayer?
    @State private var problem: String?
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack {
            PhotoImage(image: photo.image, size: .medium, placeholder: photo.placeholder, mode: .fit)
            if let player { VideoPlayer(player: player) }
            if let problem { Text(problem).font(.footnote).padding(12).glassEffect() }
        }
        .task(id: isCurrent) {
            guard isCurrent else {
                player?.pause()
                return
            }
            if player == nil, let api = app.api {
                do { player = AVPlayer(playerItem: AVPlayerItem(asset: try await Self.asset(photo, api))) } catch { problem = error.localizedDescription }
            }
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            player?.play()
        }
        .onDisappear { player?.pause() }
    }

    /// The smaller copy made for playing when there is one, as the website does. A bucket's signed
    /// address is opened by itself, so the token stays with the site.
    private static func asset(_ photo: Photo, _ api: API) async throws -> AVURLAsset {
        var request = api.media(photo.image, photo.preview == true ? .preview : .original)
        request.setValue("bytes=0-0", forHTTPHeaderField: "Range")
        let (data, response): (Data, URLResponse)
        do { (data, response) = try await API.session.data(for: request) } catch { throw APIError.from(error) }
        try API.check(response, data)
        let url = response.url ?? request.url!
        guard url.isSameOrigin(as: api.account.url) else { return AVURLAsset(url: url) }
        return AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": ["Authorization": "Bearer \(api.account.token)"]])
    }
}

private struct PhotoDetails: View {
    var photo: Photo
    var extra: [(String, String)]

    var body: some View {
        ThemedList {
            Section(photo.name) {
                if !photo.alt.isEmpty { Text(photo.alt) }
                Fact("Dimensions", "\(photo.w) × \(photo.h)")
                if let duration = photo.duration, photo.isVideo { Fact("Length", Format.duration(duration)) }
                if let size = photo.size { Fact("Size", Format.bytes(size)) }
                // The camera's own clock: it has no time zone.
                if let taken = photo.takenAt { Fact("Taken", "\(Format.shortDay(taken)), \(Format.clock(taken))") }
                if let added = photo.createdAt { Fact("Added", Format.dateTime(added)) }
                if let opens = photo.opens { Fact("Opened", Format.number(opens)) }
                if let downloads = photo.downloads { Fact("Downloads", Format.number(downloads)) }
                ForEach(extra, id: \.0) { Fact($0.0, $0.1) }
            }
        }
    }
}

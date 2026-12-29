import SwiftUI

/// A photo from the site, over its blurred placeholder until it arrives.
struct PhotoImage: View {
    var image: ImageRef
    var size: ImageSize = .thumb
    var placeholder: String?
    var mode = ContentMode.fill
    var pixels: CGFloat?
    @State private var loaded: UIImage?
    @State private var blurred: UIImage?
    @State private var failed = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        ZStack {
            if let picture = loaded ?? PhotoLoader.inMemory(PhotoLoader.name(image, size)) {
                Image(uiImage: picture).resizable().aspectRatio(contentMode: mode)
            } else if let blurred {
                Image(uiImage: blurred).resizable().interpolation(.high).aspectRatio(contentMode: mode).blur(radius: 8, opaque: true)
            } else if failed {
                Image(systemName: "photo").foregroundStyle(palette.subtle)
            }
        }
        .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity)
        .background(mode == .fill ? palette.placeholder : .clear)
        .clipped()
        .task(id: PhotoLoader.name(image, size)) {
            guard let api = app.api else { return }
            loaded = PhotoLoader.inMemory(PhotoLoader.name(image, size))
            if loaded != nil { return }
            failed = false
            blurred = PhotoLoader.placeholder(placeholder)
            do {
                let picture = try await PhotoLoader.shared.image(image, size, pixels: pixels, api: api)
                withAnimation(.easeOut(duration: 0.25)) { loaded = picture }
            } catch is CancellationError {
            } catch {
                failed = true
            }
        }
    }
}

/// A photo cropped to a square or another fixed shape, whatever its own.
struct PhotoTile: View {
    var image: ImageRef?
    var size: ImageSize = .thumb
    var placeholder: String?
    var ratio: CGFloat = 1
    var corner: CGFloat = 0
    @Environment(\.palette) private var palette

    var body: some View {
        Color.clear
            .aspectRatio(ratio, contentMode: .fit)
            .overlay {
                if let image {
                    PhotoImage(image: image, size: size, placeholder: placeholder)
                } else {
                    palette.placeholder.overlay { Image(systemName: "photo").foregroundStyle(palette.subtle) }
                }
            }
            .clipShape(.rect(cornerRadius: corner))
            .contentShape(.rect)
    }
}

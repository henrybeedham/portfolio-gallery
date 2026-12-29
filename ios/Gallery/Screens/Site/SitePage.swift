import SwiftUI

/// A page of the public site: its own theme over the app's, whichever way the phone is set.
struct SitePage<Content: View>: View {
    var theme: String
    var scheme: String
    @ViewBuilder var content: Content
    @Environment(AppModel.self) private var app
    @Environment(\.colorScheme) private var current

    var body: some View {
        let palette = app.palette(theme: theme)
        let shown = AppModel.scheme(scheme) ?? current
        content
            .environment(\.palette, palette)
            .foregroundStyle(palette.text, palette.muted, palette.subtle)
            .symbolRenderingMode(.monochrome)
            .tint(palette.tint)
            .background(palette.background)
            .environment(\.colorScheme, shown)
            .toolbarColorScheme(AppModel.scheme(scheme), for: .navigationBar)
    }
}

/// The photos of a gallery in its own layout: squares, or columns with every photo whole.
struct PhotoWall: View {
    var photos: [Photo]
    var layout: String
    var selected: Set<Int>?
    var open: (Photo) -> Void
    var zoom: Namespace.ID
    var onAppear: (Photo) -> Void = { _ in }
    @State private var width: CGFloat = 390
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    private var gap: CGFloat { CGFloat(app.session?.appearance.photoGap ?? 10) }
    private var corner: CGFloat { CGFloat(app.session?.appearance.radius ?? 0) }
    private var count: Int { width >= 1100 ? 4 : width >= 700 ? 3 : 2 }

    var body: some View {
        Group {
            if layout == "masonry" {
                HStack(alignment: .top, spacing: gap) {
                    ForEach(Array(Self.columns(photos, count).enumerated()), id: \.offset) { _, column in
                        LazyVStack(spacing: gap) { ForEach(column) { tile($0, ratio: $0.ratio) } }
                    }
                }
            } else {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: gap), count: count), spacing: gap) {
                    ForEach(photos) { tile($0, ratio: 1) }
                }
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    /// Each photo goes to the shortest column, as on the site, so reading order runs left to right.
    static func columns(_ photos: [Photo], _ count: Int) -> [[Photo]] {
        var columns = Array(repeating: [Photo](), count: count)
        var heights = Array(repeating: 0.0, count: count)
        for photo in photos {
            var target = 0
            for column in 1..<count where heights[column] < heights[target] - 0.01 { target = column }
            columns[target].append(photo)
            heights[target] += 1 / max(photo.ratio, 0.05) + 0.04
        }
        return columns
    }

    private func tile(_ photo: Photo, ratio: Double) -> some View {
        Button { open(photo) } label: {
            PhotoTile(
                image: photo.image, size: .thumb, placeholder: photo.placeholder, ratio: CGFloat(ratio),
                corner: corner
            )
            .overlay(alignment: .bottomTrailing) {
                if photo.isVideo {
                    Label(Format.duration(photo.duration), systemImage: "play.fill")
                        .font(.caption2).monospacedDigit().foregroundStyle(.white)
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .background(.black.opacity(0.45), in: .capsule)
                        .padding(6)
                }
            }
            .overlay(alignment: .topTrailing) {
                if let selected {
                    let isOn = selected.contains(photo.id)
                    Image(systemName: isOn ? "checkmark.circle.fill" : "circle")
                        .font(.title3).symbolRenderingMode(.palette)
                        .foregroundStyle(isOn ? palette.onTint : .white, isOn ? palette.tint : .black.opacity(0.3))
                        .shadow(radius: 2).padding(6)
                }
            }
        }
        .buttonStyle(.plain)
        .matchedTransitionSource(id: photo.id, in: zoom)
        .accessibilityLabel((photo.alt.isEmpty ? photo.name : photo.alt) + (photo.isVideo ? " (video)" : ""))
        .accessibilityAddTraits(selected?.contains(photo.id) == true ? .isSelected : [])
        .onAppear { onAppear(photo) }
    }
}

/// The site's descriptions, which arrive as the simple HTML its Markdown makes.
enum RichText {
    static func markdown(_ html: String) -> String {
        // What's punctuation in the words themselves stays as written.
        var text = html.replacing("\n", with: " ").replacing(/[*_`~\[\]\\]/) { "\\\($0.output)" }
        text = text.replacing(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/) { "[\($0.output.2)](\($0.output.1))" }
        text = text.replacing(/<\/?(strong|b)>/, with: "**").replacing(/<\/?(em|i)>/, with: "*")
        text = text.replacing(/<h[1-6][^>]*>/, with: "**").replacing(/<\/h[1-6]>/, with: "**\n\n")
        text = text.replacing(/<li>/, with: "• ").replacing(/<\/li>|<br\ ?\/?>/, with: "\n")
        text = text.replacing(/<\/(p|ul|ol|blockquote)>/, with: "\n\n").replacing(/<[^>]+>/, with: "")
        for (entity, character) in [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&nbsp;", " "), ("&amp;", "&")] {
            text = text.replacing(entity, with: character)
        }
        return text.replacing(/\ *\n\ */, with: "\n").replacing(/\n{3,}/, with: "\n\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func text(_ html: String) -> AttributedString {
        let source = markdown(html)
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        return (try? AttributedString(markdown: source, options: options)) ?? AttributedString(source)
    }
}

/// The photographer's details, to write or ring.
struct ContactLinks: View {
    var email: String
    var phone: String

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !email.isEmpty, let url = URL(string: "mailto:\(email)") { Link(destination: url) { Label(email, systemImage: "envelope") } }
            if !phone.isEmpty, let url = URL(string: "tel:\(phone.filter { $0.isNumber || $0 == "+" })") {
                Link(destination: url) { Label(phone, systemImage: "phone") }
            }
        }
    }
}

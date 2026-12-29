import CoreText
import SwiftUI
import UIKit

/// The site's heading font, downloaded once and kept for the widgets and for reading offline.
/// Everything else is set in the system font.
enum FontStore {
    private static let nameKey = "heading-font"
    fileprivate static let categoryKey = "heading-font-category"
    private static let folder = AppGroup.folder("Fonts")

    /// The PostScript name of the heading font, once it's been registered in this process.
    @MainActor static private(set) var heading: String?

    private static func file(_ id: String) -> URL {
        folder.appending(path: id.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" })
    }

    /// Registers the font kept from last time, so the first screen already has it.
    @MainActor static func restore() {
        guard heading == nil, let id = AppGroup.defaults.string(forKey: nameKey) else { return }
        heading = register(file(id))
    }

    /// Makes `font` the heading font. Returns whether it changed.
    @MainActor static func use(_ font: SiteAppearance.Font, from api: API) async -> Bool {
        let previous = heading
        AppGroup.defaults.set(font.category, forKey: categoryKey)
        if font.id == "system" {
            AppGroup.defaults.removeObject(forKey: nameKey)
            heading = nil
            return previous != nil
        }
        if AppGroup.defaults.string(forKey: nameKey) == font.id, heading != nil { return false }
        let file = file(font.id)
        if !FileManager.default.fileExists(atPath: file.path) {
            guard let data = try? await api.data("GET", "fonts/\(font.id)/file?weight=400"), CGFont.reading(data) != nil else { return false }
            try? data.write(to: file, options: .atomic)
        }
        guard let name = register(file) else { return false }
        AppGroup.defaults.set(font.id, forKey: nameKey)
        heading = name
        return previous != name
    }

    private static func register(_ file: URL) -> String? {
        guard let data = try? Data(contentsOf: file), let font = CGFont.reading(data), let name = font.postScriptName as String?
        else { return nil }
        // Fails harmlessly when it's already registered.
        CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
        return UIFont(name: name, size: 12) == nil ? nil : name
    }

    static func clear() {
        AppGroup.defaults.removeObject(forKey: nameKey)
        for file in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
            try? FileManager.default.removeItem(at: file)
        }
    }

    @MainActor static func uiFont(_ size: CGFloat, relativeTo style: UIFont.TextStyle) -> UIFont {
        let base = heading.flatMap { UIFont(name: $0, size: size) } ?? .systemFont(ofSize: size, weight: .semibold)
        return UIFontMetrics(forTextStyle: style).scaledFont(for: base)
    }
}

extension CGFont {
    static func reading(_ data: Data) -> CGFont? {
        CGDataProvider(data: data as CFData).flatMap { CGFont($0) }
    }
}

extension Font {
    /// The site's heading font at a size that follows Dynamic Type.
    @MainActor static func heading(_ size: CGFloat, relativeTo style: Font.TextStyle = .title2) -> Font {
        if let name = FontStore.heading { return .custom(name, size: size, relativeTo: style) }
        return .system(style, weight: .semibold)
    }

    /// For widgets and Siri, which iOS draws itself, without the fonts an app has downloaded: the
    /// phone's own serif when the site's headings are in one.
    static func widgetHeading(_ size: CGFloat) -> Font {
        let isSerif = AppGroup.defaults.string(forKey: FontStore.categoryKey) != "sans"
        return .system(size: size, weight: isSerif ? .regular : .semibold, design: isSerif ? .serif : .default)
    }

    /// The heading font leaning over, for the homepage title's alternate lines. Only the upright
    /// file is kept, so it's slanted here.
    @MainActor static func slantedHeading(_ size: CGFloat, relativeTo style: UIFont.TextStyle) -> Font {
        let upright = FontStore.uiFont(size, relativeTo: style)
        let lean = CGAffineTransform(a: 1, b: 0, c: 0.2, d: 1, tx: 0, ty: 0)
        return Font(UIFont(descriptor: upright.fontDescriptor.withMatrix(lean), size: upright.pointSize))
    }
}

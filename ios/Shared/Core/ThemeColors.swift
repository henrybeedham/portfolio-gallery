import Foundation

/// How a theme's colours are made (`src/lib/theme-colors.ts`): three seeds, from which the rest are
/// derived, plus any set by hand. A theme with only one side gets the other from it.
enum Side: String, Codable, CaseIterable, Sendable {
    case light, dark
    var other: Side { self == .light ? .dark : .light }
}

struct Seeds: Codable, Hashable, Sendable {
    var bg: String
    var text: String
    var accent: String

    static func defaults(_ side: Side) -> Seeds {
        side == .light
            ? Seeds(bg: "#f6f1e8", text: "#26231f", accent: "#26231f")
            : Seeds(bg: "#141311", text: "#ece5d9", accent: "#ece5d9")
    }
}

struct VariantSource: Codable, Hashable, Sendable {
    var seeds: Seeds
    var colors: [String: String]
}

struct ThemeToken: Hashable, Sendable {
    var key: String
    var label: String
    var optional = false
}

struct ThemeTokenGroup: Hashable, Sendable {
    var label: String
    var tokens: [ThemeToken]
}

enum ThemeColors {
    static let groups: [ThemeTokenGroup] = [
        .init(label: "Backgrounds", tokens: [
            .init(key: "bg", label: "Page"), .init(key: "bg-elevated", label: "Cards and panels"),
            .init(key: "surface", label: "Hover fill"), .init(key: "surface-strong", label: "Strong fill"),
            .init(key: "placeholder", label: "Image placeholder"),
        ]),
        .init(label: "Text", tokens: [
            .init(key: "text", label: "Text"), .init(key: "text-muted", label: "Muted text"),
            .init(key: "text-subtle", label: "Subtle text"),
        ]),
        .init(label: "Lines", tokens: [
            .init(key: "border", label: "Hairline"), .init(key: "border-strong", label: "Strong line"),
        ]),
        .init(label: "Accent", tokens: [
            .init(key: "highlight", label: "Highlight", optional: true), .init(key: "accent", label: "Selected fill"),
            .init(key: "accent-text", label: "Text on selected"),
        ]),
        .init(label: "Overlays", tokens: [
            .init(key: "header-bg", label: "Header"), .init(key: "overlay", label: "Scrim"),
            .init(key: "lightbox-bg", label: "Photo viewer"),
        ]),
        .init(label: "Status", tokens: [
            .init(key: "danger", label: "Danger"), .init(key: "danger-soft", label: "Danger tint"),
            .init(key: "warning", label: "Warning"), .init(key: "warning-soft", label: "Warning tint"),
            .init(key: "success", label: "Success"), .init(key: "success-soft", label: "Success tint"),
        ]),
        .init(label: "Charts", tokens: (1...4).map { .init(key: "chart-\($0)", label: "Series \($0)", optional: true) }),
        .init(label: "Job stages", tokens: ["overdue", "deliver", "invoice", "awaiting", "upcoming", "done"].map {
            .init(key: "stage-\($0)", label: $0.capitalized, optional: true)
        }),
    ]

    private static func read(_ value: String, _ fallback: String) -> RGBA {
        RGBA(value) ?? RGBA(fallback) ?? .black
    }

    private static func status(_ hue: Double, _ side: Side, _ bg: RGBA, _ light: Double, _ dark: Double) -> RGBA {
        let base = side == .dark ? bg.adjusted(l: 0.78, c: dark, h: hue) : bg.adjusted(l: 0.5, c: light, h: hue)
        return base.opacity(1).ensuringContrast(4.5, on: bg)
    }

    /// Every colour of a side, from its three seeds.
    static func derive(_ seeds: Seeds, _ side: Side) -> [String: String] {
        let dark = side == .dark
        let defaults = Seeds.defaults(side)
        let bg = read(seeds.bg, defaults.bg).opacity(1)
        let text = read(seeds.text, defaults.text).opacity(1)
        let accent = read(seeds.accent, RGBA(seeds.text) == nil ? defaults.text : seeds.text).opacity(1)
        let (bgL, textL, bgC) = (bg.lightness, text.lightness, bg.chroma)

        func toward(_ amount: Double) -> RGBA {
            bg.mixed(with: text, amount).adjusted(l: bgL + (textL - bgL) * amount, c: bgC * (1 + amount * 2.2), h: bg.hue)
        }
        func tone(_ amount: Double) -> RGBA {
            let base = text.mixed(with: bg, amount)
            return text.chroma >= 0.02 ? base : base.adjusted(c: max(base.chroma, bgC * 0.9), h: bg.hue)
        }

        let elevated = dark ? toward(0.035) : bg.mixed(with: .white, 0.45)
        let danger = status(30, side, bg, 0.13, 0.11)
        let warning = status(80, side, bg, 0.11, 0.11)
        let success = status(150, side, bg, 0.1, 0.09)
        let onAccent =
            [bg, text].first { $0.contrast(with: accent) >= 4.5 }
            ?? (RGBA.white.contrast(with: accent) >= RGBA.black.contrast(with: accent) ? .white : .black)

        var colors = [
            "bg": bg, "bg-elevated": elevated,
            "surface": toward(dark ? 0.06 : 0.04), "surface-strong": toward(dark ? 0.1 : 0.085),
            "placeholder": toward(dark ? 0.08 : 0.06),
            "text": text, "text-muted": tone(0.33), "text-subtle": tone(0.52),
            "border": toward(dark ? 0.14 : 0.12), "border-strong": toward(0.25),
            "accent": accent, "accent-text": onAccent,
            "header-bg": bg.opacity(dark ? 0.76 : 0.78), "overlay": bg.opacity(dark ? 0.84 : 0.82),
            "lightbox-bg": dark ? bg.mixed(with: .black, 0.35).opacity(0.95) : elevated.opacity(0.96),
            "danger": danger, "danger-soft": danger.opacity(0.1),
            "warning": warning, "warning-soft": warning.opacity(0.1),
            "success": success, "success-soft": success.opacity(0.1),
        ].mapValues(\.css)
        // A theme whose accent is its ink stays monochrome.
        if accent.distance(to: text) > 0.02 { colors["highlight"] = accent.css }
        return colors
    }

    static func resolve(_ source: VariantSource, _ side: Side) -> [String: String] {
        derive(source.seeds, side).merging(source.colors) { $1 }
    }

    /// Seeds for the other side of a theme, keeping its hues.
    static func opposite(_ seeds: Seeds, from: Side) -> Seeds {
        let defaults = Seeds.defaults(from)
        let toDark = from == .light
        let bg = read(seeds.bg, defaults.bg)
        let text = read(seeds.text, defaults.text)
        let accent = read(seeds.accent, seeds.text)
        let (l, c, bgC) = (accent.lightness, bg.chroma, bg.chroma)

        let newBg = toDark ? bg.adjusted(l: 0.2, c: min(max(c, 0.008) * 1.3, 0.05)) : bg.adjusted(l: 0.955, c: min(c * 0.7, 0.03))
        let newText =
            toDark ? bg.adjusted(l: 0.93, c: min(bgC * 0.8, 0.02), h: bg.hue)
            : bg.adjusted(l: 0.27, c: min(max(bgC, 0.01) * 1.4, 0.06), h: bg.hue)
        var newAccent = newText
        if accent.distance(to: text) > 0.02 {
            newAccent = accent.adjusted(l: toDark ? max(l, 0.76) : min(l, 0.5))
            if newAccent.chroma < 0.02, accent.chroma >= 0.02 { newAccent = newAccent.adjusted(c: accent.chroma) }
            newAccent = newAccent.ensuringContrast(4.5, on: newBg)
        }
        return Seeds(bg: newBg.opacity(1).css, text: newText.opacity(1).css, accent: newAccent.opacity(1).css)
    }
}

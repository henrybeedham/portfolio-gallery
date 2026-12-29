import SwiftUI
import UIKit

/// The colours of one of the site's themes, both sides, under the names its CSS uses.
struct Palette: Equatable, Sendable {
    var light: [String: String]
    var dark: [String: String]

    init(light: [String: String], dark: [String: String]) {
        self.light = light
        self.dark = dark
    }

    init(_ theme: SiteAppearance.Theme) { self.init(light: theme.light, dark: theme.dark) }

    /// Used until the site's own theme is known: the same Harbour a new site starts with.
    static let standard = Palette(
        light: ThemeColors.derive(Seeds(bg: "#e9eff4", text: "#14243a", accent: "#0f6e78"), .light),
        dark: ThemeColors.derive(
            ThemeColors.opposite(Seeds(bg: "#e9eff4", text: "#14243a", accent: "#0f6e78"), from: .light), .dark))

    func uiColor(_ key: String, _ side: Side) -> UIColor {
        let colors = side == .light ? light : dark
        guard let color = RGBA(colors[key]) else { return side == .light ? .black : .white }
        return UIColor(red: color.r / 255, green: color.g / 255, blue: color.b / 255, alpha: color.a)
    }

    func uiColor(_ key: String) -> UIColor {
        UIColor { traits in uiColor(key, traits.userInterfaceStyle == .dark ? .dark : .light) }
    }

    func color(_ key: String) -> Color { Color(uiColor: uiColor(key)) }
    func color(_ key: String, _ scheme: ColorScheme) -> Color { Color(uiColor: uiColor(key, scheme == .dark ? .dark : .light)) }

    var background: Color { color("bg") }
    var card: Color { color("bg-elevated") }
    var surface: Color { color("surface") }
    var placeholder: Color { color("placeholder") }
    var text: Color { color("text") }
    var muted: Color { color("text-muted") }
    var subtle: Color { color("text-subtle") }
    var border: Color { color("border") }
    var danger: Color { color("danger") }
    var warning: Color { color("warning") }
    var success: Color { color("success") }

    /// The theme's highlight, or its ink in a monochrome theme.
    var tint: Color { Color(uiColor: uiTint) }
    var uiTint: UIColor {
        UIColor { traits in
            let side: Side = traits.userInterfaceStyle == .dark ? .dark : .light
            return uiColor((side == .light ? light : dark)["highlight"] == nil ? "text" : "highlight", side)
        }
    }
    func tint(_ scheme: ColorScheme) -> Color {
        color((scheme == .dark ? dark : light)["highlight"] == nil ? "text" : "highlight", scheme)
    }

    /// What's written on a button filled with the tint.
    var onTint: Color {
        Color(uiColor: UIColor { traits in
            let side: Side = traits.userInterfaceStyle == .dark ? .dark : .light
            let colors = side == .light ? light : dark
            guard let fill = RGBA(colors["highlight"] ?? colors["text"]), let page = RGBA(colors["bg"]) else { return .white }
            return page.contrast(with: fill) >= 4.5 ? uiColor("bg", side)
                : RGBA.white.contrast(with: fill) >= RGBA.black.contrast(with: fill) ? .white : .black
        })
    }

    /// Chart series 1–4, from the theme or from its tint.
    func series(_ number: Int) -> Color {
        Color(uiColor: UIColor { traits in
            let side: Side = traits.userInterfaceStyle == .dark ? .dark : .light
            let colors = side == .light ? light : dark
            if colors["chart-\(number)"] != nil { return uiColor("chart-\(number)", side) }
            return [uiTint.resolvedColor(with: traits), uiColor("warning", side), uiColor("success", side), uiColor("text-subtle", side)][
                min(max(number, 1), 4) - 1]
        })
    }

    func stage(_ stage: Stage) -> Color {
        let fallback =
            switch stage {
            case .overdue: "danger"
            case .deliver: "warning"
            case .invoice, .awaiting: "text-muted"
            case .upcoming, .tentative: "text-subtle"
            case .done: "success"
            }
        let key = stage == .tentative ? "stage-upcoming" : "stage-\(stage.rawValue)"
        return light[key] == nil || dark[key] == nil ? color(fallback) : color(key)
    }
}

extension EnvironmentValues {
    @Entry var palette = Palette.standard
}

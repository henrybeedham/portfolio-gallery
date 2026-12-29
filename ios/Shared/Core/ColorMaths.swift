import Foundation

/// The site's colour maths (`src/lib/color.ts`), so the theme editor's preview is what the site will
/// show. Mixing and lightness changes happen in OKLab, so blends stay even across hues.
struct RGBA: Equatable, Sendable {
    /// 0–255
    var r: Double
    var g: Double
    var b: Double
    /// 0–1
    var a: Double = 1

    static let white = RGBA(r: 255, g: 255, b: 255)
    static let black = RGBA(r: 0, g: 0, b: 0)

    /// Reads `#rgb`, `#rrggbb(aa)`, `rgb()`/`rgba()` and `hsl()`/`hsla()`.
    init?(_ value: String?) {
        guard let v = value?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !v.isEmpty else { return nil }
        if v.hasPrefix("#") {
            var hex = String(v.dropFirst())
            guard hex.allSatisfy(\.isHexDigit) else { return nil }
            if hex.count == 3 || hex.count == 4 { hex = hex.map { "\($0)\($0)" }.joined() }
            guard hex.count == 6 || hex.count == 8, let number = UInt64(hex, radix: 16) else { return nil }
            let full = hex.count == 6 ? number << 8 | 0xff : number
            self.init(
                r: Double(full >> 24 & 0xff), g: Double(full >> 16 & 0xff), b: Double(full >> 8 & 0xff), a: Double(full & 0xff) / 255)
            return
        }
        guard let match = v.wholeMatch(of: /(rgba?|hsla?)\(([^)]+)\)/) else { return nil }
        let parts = match.2.split { " ,/\t\n".contains($0) }.map(String.init)
        guard parts.count >= 3 else { return nil }
        func number(_ part: String, _ scale: Double) -> Double? {
            part.hasSuffix("%") ? Double(part.dropLast()).map { $0 / 100 * scale } : Double(part)
        }
        guard let alpha = parts.count > 3 ? number(parts[3], 1) : 1 else { return nil }
        var rgb: [Double]
        if match.1.hasPrefix("rgb") {
            rgb = parts.prefix(3).compactMap { number($0, 255) }
        } else {
            let numbers = parts.prefix(3).compactMap { Double($0.replacing("%", with: "").replacing("deg", with: "")) }
            guard numbers.count == 3 else { return nil }
            rgb = Self.hsl(numbers[0], numbers[1] / 100, numbers[2] / 100)
        }
        guard rgb.count == 3 else { return nil }
        rgb = rgb.map { $0.clamped(0, 255) }
        self.init(r: rgb[0], g: rgb[1], b: rgb[2], a: alpha.clamped(0, 1))
    }

    init(r: Double, g: Double, b: Double, a: Double = 1) {
        (self.r, self.g, self.b, self.a) = (r, g, b, a)
    }

    private static func hsl(_ h: Double, _ s: Double, _ l: Double) -> [Double] {
        let a = s * min(l, 1 - l)
        func f(_ n: Double) -> Double {
            let k = (n + h / 30).truncatingRemainder(dividingBy: 12)
            return l - a * max(-1, min(k - 3, min(9 - k, 1)))
        }
        return [f(0) * 255, f(8) * 255, f(4) * 255]
    }

    /// `#rrggbb` when opaque, otherwise `rgba(r, g, b, a)`.
    var css: String {
        func whole(_ value: Double) -> Int { Int((value.clamped(0, 255) + 0.5).rounded(.down)) }
        if a >= 0.999 { return String(format: "#%02x%02x%02x", whole(r), whole(g), whole(b)) }
        let alpha = (a * 1000 + 0.5).rounded(.down) / 1000
        return "rgba(\(whole(r)), \(whole(g)), \(whole(b)), \(alpha.formatted(.number.precision(.fractionLength(0...3)).locale(Locale(identifier: "en_US_POSIX")))))"
    }

    func opacity(_ alpha: Double) -> RGBA { RGBA(r: r, g: g, b: b, a: alpha) }

    // MARK: OKLab

    private static func toLinear(_ c: Double) -> Double {
        let v = c / 255
        return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
    }

    private static func fromLinear(_ v: Double) -> Double {
        255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * pow(max(v, 0), 1 / 2.4) - 0.055)
    }

    private var oklab: (Double, Double, Double) {
        let (lr, lg, lb) = (Self.toLinear(r), Self.toLinear(g), Self.toLinear(b))
        let l = cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
        let m = cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
        let s = cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
        return (
            0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
        )
    }

    private static func unclamped(_ L: Double, _ A: Double, _ B: Double) -> (Double, Double, Double) {
        let l = pow(L + 0.3963377774 * A + 0.2158037573 * B, 3)
        let m = pow(L - 0.1055613458 * A - 0.0638541728 * B, 3)
        let s = pow(L - 0.0894841775 * A - 1.291485548 * B, 3)
        return (
            fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
            fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
            fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
        )
    }

    private init(oklab L: Double, _ A: Double, _ B: Double, alpha: Double = 1) {
        let (r, g, b) = Self.unclamped(L, A, B)
        self.init(r: r.clamped(0, 255), g: g.clamped(0, 255), b: b.clamped(0, 255), a: alpha)
    }

    var lightness: Double { oklab.0 }
    var chroma: Double { hypot(oklab.1, oklab.2) }
    var hue: Double {
        let (_, a, b) = oklab
        return (atan2(b, a) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
    }

    /// The colour with its OKLCH lightness, chroma or hue changed. Chroma is reduced until it fits in
    /// sRGB, so hues don't shift when clamped.
    func adjusted(l: Double? = nil, c: Double? = nil, h: Double? = nil) -> RGBA {
        let (l, c, h) = (l ?? lightness, c ?? chroma, (h ?? hue) * .pi / 180)
        var chroma = c
        while chroma >= 0 {
            let (r, g, b) = Self.unclamped(l, chroma * cos(h), chroma * sin(h))
            if [r, g, b].allSatisfy({ $0 >= -0.5 && $0 <= 255.5 }) {
                return RGBA(oklab: l, chroma * cos(h), chroma * sin(h), alpha: a)
            }
            chroma -= 0.005
        }
        return RGBA(oklab: l, 0, 0, alpha: a)
    }

    /// `amount` of the way to `other`, keeping this colour's alpha.
    func mixed(with other: RGBA, _ amount: Double) -> RGBA {
        let (x, y, t) = (oklab, other.oklab, amount.clamped(0, 1))
        return RGBA(oklab: x.0 + (y.0 - x.0) * t, x.1 + (y.1 - x.1) * t, x.2 + (y.2 - x.2) * t, alpha: a)
    }

    func distance(to other: RGBA) -> Double {
        let (x, y) = (oklab, other.oklab)
        return sqrt(pow(x.0 - y.0, 2) + pow(x.1 - y.1, 2) + pow(x.2 - y.2, 2))
    }

    var luminance: Double { 0.2126 * Self.toLinear(r) + 0.7152 * Self.toLinear(g) + 0.0722 * Self.toLinear(b) }

    /// WCAG contrast ratio with another opaque colour, 1–21.
    func contrast(with other: RGBA) -> Double {
        let (x, y) = (max(luminance, other.luminance), min(luminance, other.luminance))
        return (x + 0.05) / (y + 0.05)
    }

    func ensuringContrast(_ ratio: Double, on bg: RGBA) -> RGBA {
        guard contrast(with: bg) < ratio else { return self }
        let step = bg.lightness > 0.6 ? -0.02 : 0.02
        var current = self
        for _ in 0..<40 where current.contrast(with: bg) < ratio {
            current = current.adjusted(l: (current.lightness + step).clamped(0, 1))
        }
        return current
    }
}

extension Double {
    func clamped(_ low: Double, _ high: Double) -> Double { min(high, max(low, self)) }
}

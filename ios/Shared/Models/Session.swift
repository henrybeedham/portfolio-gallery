import Foundation

/// What a site says about itself to anyone (`GET /api/app/v1`), to check there's one at an address.
struct SiteCard: Codable, Sendable {
    var app: String
    var api: Int
    var title: String
}

/// The site as the app runs it: what's switched on, what needs attention and how it looks.
struct SiteSession: Codable, Sendable, Equatable {
    var title: String
    var origin: String
    var username: String
    var minPasswordLength: Int
    var features: Features
    var badges: Badges
    /// Whether the site can say if there's a newer version of itself.
    var updatesOffered: Bool
    var serverless: Bool
    var storage: String
    var appearance: SiteAppearance

    struct Badges: Codable, Sendable, Equatable {
        var unreadEnquiries: Int
        var openErrors: Int
        var updateAvailable: Bool
    }
}

enum Feature: String, CaseIterable, Sendable {
    case jobs, invoices, enquiries, analytics, lightroom, app, widgets, mcp

    var label: String {
        switch self {
        case .jobs: "Jobs"
        case .invoices: "Invoices"
        case .enquiries: "Enquiries"
        case .analytics: "Analytics"
        case .lightroom: "Lightroom"
        case .app: "iPhone App"
        case .widgets: "Widgets"
        case .mcp: "MCP"
        }
    }

    var note: String? {
        switch self {
        case .app: "Run the site from this app."
        case .widgets: "iPhone widgets through Scriptable. This app’s own widgets don’t need it."
        case .mcp: "Connect AI assistants."
        default: nil
        }
    }
}

/// Which parts of the site are on. One the app doesn't know, or the site doesn't have, is off.
struct Features: Codable, Sendable, Equatable {
    var on: [String: Bool]

    init(from decoder: Decoder) throws { on = try decoder.singleValueContainer().decode([String: Bool].self) }
    init(_ on: [String: Bool]) { self.on = on }
    func encode(to encoder: Encoder) throws {
        var box = encoder.singleValueContainer()
        try box.encode(on)
    }

    subscript(feature: Feature) -> Bool {
        get { on[feature.rawValue] ?? false }
        set { on[feature.rawValue] = newValue }
    }
}

struct SiteAppearance: Codable, Sendable, Equatable {
    var version: String
    var admin: Choice
    var site: Choice
    var headingFont: Font
    var bodyFont: Font
    var radius: Double
    var photoGap: Double
    var themes: [Theme]

    struct Choice: Codable, Sendable, Equatable {
        var theme: String
        var scheme: String
    }
    struct Font: Codable, Sendable, Equatable {
        var id: String
        var name: String
        var category: String
    }
    struct Theme: Codable, Sendable, Equatable, Identifiable {
        var id: String
        var name: String
        var light: [String: String]
        var dark: [String: String]
    }

    func theme(_ id: String) -> Theme? { themes.first { $0.id == id } ?? themes.first }
}

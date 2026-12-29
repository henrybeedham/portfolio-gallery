import Foundation

struct ThemeSwatch: Codable, Hashable, Sendable {
    var bg: String
    var surface: String
    var text: String
    var muted: String
    var border: String
    var accent: String
}

struct ThemeSummary: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var name: String
    var description: String
    var source: String
    var generated: Sides<Bool>
    var swatch: Sides<ThemeSwatch>

    var isBuiltIn: Bool { source == "built-in" }

    struct Sides<Value: Codable & Hashable & Sendable>: Codable, Hashable, Sendable {
        var light: Value
        var dark: Value
        subscript(side: Side) -> Value { side == .light ? light : dark }
    }
}

struct ThemeDraft: Codable, Hashable, Sendable {
    var name: String
    var description: String
    var light: VariantSource?
    var dark: VariantSource?
    var invoice: [String: String]

    subscript(side: Side) -> VariantSource? {
        get { side == .light ? light : dark }
        set { if side == .light { light = newValue } else { dark = newValue } }
    }

    /// The seeds and colours of a side, generated from the other one when it wasn't designed.
    func source(_ side: Side) -> VariantSource {
        if let own = self[side] { return own }
        if let other = self[side.other] { return VariantSource(seeds: ThemeColors.opposite(other.seeds, from: side.other), colors: [:]) }
        return VariantSource(seeds: .defaults(side), colors: [:])
    }

    /// As the site takes it, with a side that follows the other sent as null.
    var body: JSONValue {
        func side(_ source: VariantSource?) -> JSONValue { source.flatMap { try? JSONValue.encoding($0) } ?? .null }
        return [
            "name": .string(name), "description": .string(description), "light": side(light), "dark": side(dark),
            "invoice": .object(invoice.mapValues(JSONValue.string)),
        ]
    }
}

struct ThemeEditorData: Codable, Sendable {
    var id: String?
    var draft: ThemeDraft
    var builtIn: Bool
    var photos: [ImageRef]
}

struct FontSummary: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var name: String
    var category: String
    var source: String
    var files: [File]
    struct File: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var weight: String
        var style: String
        var format: String
    }
}

struct Appearance: Codable, Hashable, Sendable {
    var theme: String
    var scheme: String
    var adminTheme: String
    var adminScheme: String
    var headingFont: String
    var bodyFont: String
    var radius: Double
    var contrast: Double
    var textSize: Double
    var density: String
    var photoGap: Double
    var glass: Double
}

struct AppearanceData: Codable, Sendable {
    var appearance: Appearance
    var hiddenBuiltIns: Int
    var themes: [ThemeSummary]
    var fonts: [FontSummary]
    var inUse: [String: String]
}

struct SiteSettings: Codable, Hashable, Sendable {
    var siteTitle: String
    var copyright: String
    var heroTitle: String
    var heroDescription: String
    var heroImage: String?
    var featuredAlbumId: Int?
    var galleriesIntro: String
    var aboutTitle: String
    var aboutText: String
    var contactEmail: String
    var contactPhone: String
    var showContactOnHome: Bool
    var discordWebhook: String
    var notifications: [String: Bool]
    var defaultDescription: String
    var defaultAlbumTheme: String
    var defaultAlbumScheme: String
    var defaultLayout: String
    var defaultSort: String
    var defaultPublic: Bool
    var defaultShowOnHome: Bool
    var defaultExpiryDays: Int
}

struct SettingsData: Codable, Sendable {
    var current: SiteSettings
    var featurable: [Featurable]
    var themes: [ThemeSummary]
    var push: Push
    var passkeys: [Passkey]
    var username: String

    struct Featurable: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var title: String
        var expired: Bool
        var locked: Bool
    }
    struct Push: Codable, Sendable {
        var devices: [Device]
        struct Device: Codable, Hashable, Identifiable, Sendable {
            var id: Int
            var name: String
            var createdAt: String
        }
    }
    struct Passkey: Codable, Hashable, Identifiable, Sendable {
        var id: String
        var name: String
        var createdAt: String
        var lastUsedAt: String?
    }
}

/// An app or script signed in with a token: this app's devices, Lightroom, MCP and widgets.
struct Token: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var name: String
    var createdAt: String
    var lastUsedAt: String?
    var current: Bool?
}

struct DeviceList: Codable, Sendable { var devices: [Token] }

struct ErrorsData: Codable, Sendable {
    var errors: [Report]
    var observability: Observability

    struct Report: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var source: String
        var name: String
        var message: String
        var stack: String
        var path: String
        var method: String
        var userAgent: String
        var count: Int
        var firstSeen: String
        var lastSeen: String
        var resolvedAt: String?
    }
    struct Observability: Codable, Sendable {
        var sentry: Bool
        var tracing: String?
        var jsonLogs: Bool
    }
}

struct BackupsData: Codable, Sendable {
    var backups: [Backup]
    var originalBytes: Int
    struct Backup: Codable, Hashable, Identifiable, Sendable {
        var name: String
        var reason: String
        var createdAt: String
        var size: Int
        var id: String { name }
    }
}

struct StorageData: Codable, Sendable {
    var current: Config
    var description: String
    var bytes: Int
    var serverless: Bool
    var blobInEnvironment: Bool
    var job: SiteTask?

    /// Secrets come back as whether one is saved, never as themselves.
    struct Config: Codable, Hashable, Sendable {
        var kind: String
        var preset: String?
        var endpoint: String?
        var region: String?
        var bucket: String?
        var accessKeyId: String?
        var pathStyle: Bool?
        var hasSecret: Bool?
        var hasToken: Bool?
        var fromEnvironment: Bool?
    }
}

struct UpdatesData: Codable, Sendable {
    var status: Status
    /// A published Docker image, which updates by pulling a new one.
    var image: Bool

    struct Status: Codable, Sendable {
        /// `upstream`, `disconnected`, `error`, `current`, `deploying`, `pull` or `available`.
        var state: String
        var repo: String
        var tokenUrl: String?
        var message: String?
        var checkedAt: String?
        var version: Version?
        var latest: Version?
        var changes: [Version]?
        var more: Int?
        var files: Int?
    }
    struct Version: Codable, Hashable, Sendable {
        var sha: String
        var date: String
        var message: String
        var url: String
    }
}

struct LightroomData: Codable, Sendable {
    var tokens: [Token]
    var origin: String
}

struct MCPData: Codable, Sendable {
    var endpoint: String
    var tokens: [Token]
    var tools: [Tool]
    struct Tool: Codable, Hashable, Identifiable, Sendable {
        var name: String
        var title: String
        var description: String
        var writes: Bool
        var id: String { name }
    }
}

struct WidgetsData: Codable, Sendable {
    var tokens: [Token]
    var script: String
}

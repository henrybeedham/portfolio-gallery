import Foundation

struct ImageRef: Codable, Hashable, Sendable {
    var key: String
    var v: Int
    var w: Int
    var h: Int
    /// Signed addresses, when photos are kept in a bucket or Blob store.
    var src: [String: String]?

    var ratio: Double { w > 0 && h > 0 ? Double(w) / Double(h) : 1 }
}

/// A photo or video, as visitors see it. In the admin it also has its tags, size and counts.
struct Photo: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var key: String
    var v: Int
    var w: Int
    var h: Int
    var src: [String: String]?
    var name: String
    var alt: String
    var placeholder: String?
    var kind: String?
    var duration: Double?
    var preview: Bool?
    var section: Int?
    var tags: [Int]?
    var size: Int?
    var downloads: Int?
    var opens: Int?
    var takenAt: String?
    var createdAt: String?

    var image: ImageRef { ImageRef(key: key, v: v, w: w, h: h, src: src) }
    var isVideo: Bool { kind == "video" }
    var ratio: Double { image.ratio }
}

struct Tag: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var name: String
}

struct AlbumSection: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
    var description: String
    var count: Int
}

struct AlbumSummary: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var slug: String
    var title: String
    var count: Int?
    var date: String?
    var locked: Bool
    var cover: ImageRef?
    var isPublic: Bool
    var showOnHome: Bool
    var isFeatured: Bool
    var expired: Bool
    var expiresAt: String?
    var createdAt: String
    var views: Int
    var photoDownloads: Int
    var albumDownloads: Int

    var placement: String { isFeatured ? "Featured" : showOnHome ? "Homepage" : "Link only" }
}

struct AlbumList: Codable, Sendable { var albums: [AlbumSummary] }

struct AlbumForm: Codable, Hashable, Sendable {
    var title: String
    var slug: String
    var description: String
    var albumDate: String
    var isPublic: Bool
    var showOnHome: Bool
    var passwordEnabled: Bool
    var expiresAt: String
    var theme: String
    var scheme: String
    var layout: String
    var sortOrder: String
    var sectionsCollapsed: Bool

    /// Every field the site's form has; one left out would be saved as blank or off.
    func body(password: String) -> JSONValue {
        [
            "title": .string(title), "slug": .string(slug), "description": .string(description),
            "album_date": .string(albumDate), "is_public": .bool(isPublic), "show_on_home": .bool(showOnHome),
            "password_enabled": .bool(passwordEnabled), "password": .string(password), "expires_at": .string(expiresAt),
            "theme": .string(theme), "scheme": .string(scheme), "layout": .string(layout),
            "sort_order": .string(sortOrder), "sections_collapsed": .bool(sectionsCollapsed),
        ]
    }
}

struct NewAlbum: Codable, Sendable {
    var origin: String
    var job: JobRef?
    var themes: [ThemeSummary]
    var siteTheme: String
    var siteScheme: String
    var defaults: AlbumForm
}

struct AlbumDetail: Codable, Sendable {
    var origin: String
    var importDir: String
    var serverless: Bool
    var album: Info
    var form: AlbumForm
    var themes: [ThemeSummary]
    var siteTheme: String
    var siteScheme: String
    var photos: [Photo]
    var tags: [Tag]
    var sections: [AlbumSection]
    var stats: Stats
    var activity: [Day]
    var audience: Audience
    /// Maintenance that's still running.
    var job: SiteTask?
    var bookings: [JobRef]

    struct Info: Codable, Sendable {
        var id: Int
        var title: String
        var slug: String
        var isPublic: Bool
        var hasPassword: Bool
        var expired: Bool
        var coverPhotoId: Int?
        var effectiveCoverId: Int?
        var albumDate: String?
        var expiresAt: String?
        var listed: Bool
        var backgroundPhotoId: Int?
        var views: Int
        var photoDownloads: Int
        var albumDownloads: Int
        var createdAt: String
    }
    struct Stats: Codable, Sendable {
        var count: Int
        var bytes: Int
    }
    struct Day: Codable, Sendable, Hashable {
        var day: String
        var views: Int
        var downloads: Int
    }
    struct Audience: Codable, Sendable {
        var publishedAt: String?
        var firstViewedAt: String?
        var firstDownloadAt: String?
        var hoursToView: Double?
        var hoursToDownload: Double?
        var sources: [Share]
        var devices: [Share]
        var favourites: [FavouritePhoto]
    }
}

struct FavouritePhoto: Codable, Sendable, Hashable, Identifiable {
    var id: Int
    var key: String
    var v: Int
    var name: String
    var albumId: Int
    var albumTitle: String
    var opens: Int
    var downloads: Int
    var image: ImageRef { ImageRef(key: key, v: v, w: 1, h: 1) }
}

/// Work the site carries on with in the background, followed at `tasks/:id`.
struct SiteTask: Codable, Sendable, Hashable, Identifiable {
    var id: String
    var kind: String
    var label: String
    var total: Int
    var done: Int
    var failed: Int
    var status: String
    var message: String?
    var isRunning: Bool { status == "running" }
}

struct TaskAnswer: Codable, Sendable { var job: SiteTask }

struct Share: Codable, Hashable, Sendable, Identifiable {
    var key: String
    var label: String
    var value: Int
    var note: String?
    var id: String { key }
}

// MARK: As visitors see it

struct AlbumCard: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var slug: String
    var title: String
    var count: Int?
    var date: String?
    var locked: Bool
    var cover: ImageRef?
}

struct GalleryView: Codable, Hashable, Sendable {
    var sort: String
    var tag: Int?
    var seed: Int?
}

struct Homepage: Codable, Sendable {
    var featured: Featured?
    var albums: [AlbumCard]
    var settings: Words

    struct Featured: Codable, Sendable {
        var slug: String
        var title: String
        var descriptionHtml: String
        var layout: String
        var sortOrder: String
        var total: Int
        var locked: Bool
        var view: GalleryView
        var photos: [Photo]
        var cover: ImageRef?
        var passwordProtected: Bool
    }
    /// The site settings that show on the homepage.
    struct Words: Codable, Sendable {
        var siteTitle: String
        var copyright: String
        var heroTitle: String
        var heroDescription: String
        var heroImage: String?
        var galleriesIntro: String
        var aboutTitle: String
        var aboutText: String
        var contactEmail: String
        var contactPhone: String
        var showContactOnHome: Bool
        var features: Features
    }
}

struct Gallery: Codable, Sendable {
    /// `ok`, or `locked` while its password hasn't been given.
    var status: String
    var expired: Bool
    var theme: PageTheme
    var album: Info
    var descriptionHtml: String?
    var tags: [Tag]?
    var sections: [ViewSection]?
    var view: GalleryView?
    var photos: [Photo]?
    var total: Int?
    var albumCount: Int?
    var background: ImageRef?
    /// Who to ask, once it's expired.
    var contact: Contact?

    struct Contact: Codable, Sendable {
        var email: String
        var phone: String
    }
    struct PageTheme: Codable, Sendable {
        var id: String
        var scheme: String
    }
    struct Info: Codable, Sendable {
        var id: Int
        var slug: String
        var title: String
        var albumDate: String?
        var expiresAt: String?
        var layout: String
        var sectionsCollapsed: Bool
        var hasPassword: Bool
        var isPublic: Bool
    }
}

/// A section as it is in the visitor's view: how many photos, and where they start.
struct ViewSection: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
    var description: String
    var count: Int
    var start: Int
    var preview: [Photo]
}

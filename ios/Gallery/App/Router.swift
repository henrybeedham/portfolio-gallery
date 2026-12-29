import SwiftUI

/// A page of the app. Everything under one of the sections pushes onto its stack.
enum Route: Hashable {
    /// A section's own page, when it's reached from More rather than a tab.
    case section(AppSection)
    case album(Int)
    case albumInsights(Int)
    case albumMaintenance(Int)
    case job(Int)
    case calendar
    case invoice(Int)
    case taxYear
    case invoiceSettings
    case settings(SettingsPage)
    case error(Int)
    /// As visitors see them.
    case homepage
    case gallery(slug: String, preview: Bool)
}

enum SettingsPage: String, Hashable, CaseIterable {
    case general, homepage, contact, newAlbums, notifications, signIn, features, appearance, storage, backups, updates, errors
}

enum AppSection: String, Hashable, CaseIterable, Identifiable {
    case dashboard, albums, jobs, enquiries, invoices, analytics, lightroom, devices, widgets, mcp, settings, more

    var id: String { rawValue }

    var label: String {
        switch self {
        case .dashboard: "Dashboard"
        case .albums: "Galleries"
        case .jobs: "Jobs"
        case .enquiries: "Enquiries"
        case .invoices: "Invoices"
        case .analytics: "Analytics"
        case .lightroom: "Lightroom"
        case .devices: "iPhone App"
        case .widgets: "Widgets"
        case .mcp: "MCP"
        case .settings: "Settings"
        case .more: "More"
        }
    }

    var icon: String {
        switch self {
        case .dashboard: "square.grid.2x2"
        case .albums: "photo.on.rectangle.angled"
        case .jobs: "briefcase"
        case .enquiries: "tray"
        case .invoices: "sterlingsign.circle"
        case .analytics: "chart.bar"
        case .lightroom: "camera.aperture"
        case .devices: "ipad.and.iphone"
        case .widgets: "widget.small"
        case .mcp: "powerplug"
        case .settings: "gearshape"
        case .more: "ellipsis"
        }
    }

    var feature: Feature? {
        switch self {
        case .jobs: .jobs
        case .enquiries: .enquiries
        case .invoices: .invoices
        case .analytics: .analytics
        case .lightroom: .lightroom
        case .widgets: .widgets
        case .mcp: .mcp
        default: nil
        }
    }

    static let work: [AppSection] = [.albums, .jobs, .enquiries, .invoices, .analytics]
    static let apps: [AppSection] = [.lightroom, .devices, .widgets, .mcp]
}

/// Something to fill in, shown over whatever is on screen.
enum Editor: Identifiable, Hashable {
    case newAlbum(job: Int?)
    case newJob
    case newInvoice(job: Int?, from: Int?)
    case search

    var id: Self { self }
}

/// Where the app is: which section, and the pages opened in each. A tab bar on an iPhone and a
/// sidebar on an iPad show the same thing, so turning or resizing an iPad keeps your place.
@MainActor @Observable
final class Router {
    static let shared = Router()

    private(set) var section = AppSection.dashboard
    private var paths: [AppSection: [Route]] = [:]
    /// The section open under More, on an iPhone.
    private var underMore: AppSection?
    /// Which of a list's filters to show, when a link asks for one.
    var filters: [AppSection: String] = [:]
    var editor: Editor?

    func reset() {
        section = .dashboard
        paths = [:]
        underMore = nil
        filters = [:]
        editor = nil
    }

    // MARK: Tabs

    /// Home, Galleries, the first two other features that are on, and More.
    static func tabs(_ has: (Feature) -> Bool) -> [AppSection] {
        let extra = [AppSection.jobs, .invoices, .enquiries, .analytics].filter { $0.feature.map(has) ?? true }
        return [.dashboard, .albums] + extra.prefix(2) + [.more]
    }

    func tab(in tabs: [AppSection]) -> AppSection { tabs.contains(section) ? section : .more }

    func choose(tab: AppSection, in tabs: [AppSection]) {
        if tab == .more {
            // Tapping More while it's showing goes back to its list, as tabs do.
            if self.tab(in: tabs) == .more { underMore = nil }
            section = underMore ?? .more
        } else {
            if section == tab { paths[tab] = [] }
            section = tab
        }
    }

    func path(for tab: AppSection, in tabs: [AppSection]) -> Binding<[Route]> {
        guard tab == .more else { return path(for: tab) }
        return Binding {
            guard let under = self.underMore, !tabs.contains(under) else { return [] }
            return [.section(under)] + (self.paths[under] ?? [])
        } set: { path in
            let visible = self.tab(in: tabs) == .more
            if case .section(let under)? = path.first {
                self.underMore = under
                self.paths[under] = Array(path.dropFirst())
                if visible { self.section = under }
            } else {
                self.underMore = nil
                if visible { self.section = .more }
            }
        }
    }

    func path(for section: AppSection) -> Binding<[Route]> {
        Binding { self.paths[section] ?? [] } set: { self.paths[section] = $0 }
    }

    // MARK: Going places

    func show(_ section: AppSection, filter: String? = nil) {
        if let filter { filters[section] = filter }
        paths[section] = []
        go(to: section)
    }

    /// Opens a page in its own section, over the section's list.
    func open(_ route: Route) {
        let home: AppSection =
            switch route {
            case .section(let section): section
            case .album, .albumInsights, .albumMaintenance, .gallery, .homepage: .albums
            case .job, .calendar: .jobs
            case .invoice, .taxYear, .invoiceSettings: .invoices
            case .settings, .error: .settings
            }
        paths[home] = if case .section = route { [] } else { [route] }
        go(to: home)
    }

    /// Opens a page over the one that's showing.
    func push(_ route: Route) {
        let home = section == .more ? .dashboard : section
        paths[home, default: []].append(route)
    }

    private func go(to section: AppSection) {
        editor = nil
        self.section = section
        if section != .more { underMore = section }
    }

    func back() {
        _ = paths[section]?.popLast()
    }

    /// One of the site's own addresses (`/admin/jobs/3`), or the app's (`portfolio-gallery://jobs/3`).
    @discardableResult
    func open(_ url: URL) -> Bool {
        var parts = url.pathComponents.filter { $0 != "/" }
        if url.scheme == "portfolio-gallery" {
            if let host = url.host() { parts.insert(host, at: 0) }
        } else if parts.first == "admin" {
            parts.removeFirst()
        } else {
            return false
        }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { query.first { $0.name == name }?.value }
        let id = parts.count > 1 ? Int(parts[1]) : nil
        switch parts.first {
        case nil, "dashboard": show(.dashboard)
        case "search": editor = .search
        case "albums" where parts.dropFirst().first == "new": editor = .newAlbum(job: value("job").flatMap(Int.init))
        case "jobs" where parts.dropFirst().first == "new": editor = .newJob
        case "invoices" where parts.dropFirst().first == "new":
            editor = .newInvoice(job: value("job").flatMap(Int.init), from: value("from").flatMap(Int.init))
        case "albums": id.map { open(.album($0)) } ?? show(.albums, filter: value("show"))
        case "jobs" where parts.dropFirst().first == "calendar": open(.calendar)
        case "jobs": id.map { open(.job($0)) } ?? show(.jobs, filter: value("show"))
        case "invoices" where parts.dropFirst().first == "tax-year": open(.taxYear)
        case "invoices" where parts.dropFirst().first == "settings": open(.invoiceSettings)
        case "invoices": id.map { open(.invoice($0)) } ?? show(.invoices, filter: value("show"))
        case "enquiries": show(.enquiries)
        case "analytics": show(.analytics, filter: value("tab"))
        case "lightroom": show(.lightroom)
        case "app": show(.devices)
        case "widgets": show(.widgets)
        case "mcp": show(.mcp)
        case "site":
            if let slug = parts.dropFirst().first { open(.gallery(slug: slug, preview: value("preview") != nil)) } else { open(.homepage) }
        case "settings":
            if let page = parts.dropFirst().first.flatMap(SettingsPage.init(rawValue:)) { open(.settings(page)) } else { show(.settings) }
        default: return false
        }
        return true
    }
}

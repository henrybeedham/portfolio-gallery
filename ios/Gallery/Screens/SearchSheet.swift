import SwiftUI

/// Finds pages, galleries, jobs, invoices and clients, whichever of them are switched on.
struct SearchSheet: View {
    @State private var query = ""
    @State private var isSearching = true
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss

    private static let pages: [(title: String, href: String, feature: Feature?)] = [
        ("Dashboard", "/admin", nil), ("Galleries", "/admin/albums", nil), ("New Album", "/admin/albums/new", nil),
        ("Jobs", "/admin/jobs", .jobs), ("New Job", "/admin/jobs/new", .jobs), ("Calendar Subscription", "/admin/jobs/calendar", .jobs),
        ("Enquiries", "/admin/enquiries", .enquiries), ("Invoices", "/admin/invoices", .invoices),
        ("New Invoice", "/admin/invoices/new", .invoices), ("Invoice Settings", "/admin/invoices/settings", .invoices),
        ("Tax Year", "/admin/invoices/tax-year", .invoices), ("Analytics", "/admin/analytics", .analytics),
        ("Lightroom", "/admin/lightroom", .lightroom), ("iPhone App", "/admin/app", nil), ("Widgets", "/admin/widgets", .widgets),
        ("MCP", "/admin/mcp", .mcp), ("Settings", "/admin/settings", nil), ("Features", "/admin/settings/features", nil),
        ("Appearance", "/admin/settings/appearance", nil), ("Storage", "/admin/settings/storage", nil),
        ("Backups", "/admin/settings/backups", nil), ("Errors", "/admin/settings/errors", nil),
    ]
    private static let groups = [
        (kind: "job", label: "Jobs", limit: 8), (kind: "gallery", label: "Galleries", limit: 6), (kind: "invoice", label: "Invoices", limit: 6),
        (kind: "client", label: "Clients", limit: 5),
    ]

    var body: some View {
        NavigationStack {
            ResourceView("search", as: [SearchEntry].self) { entries in
                let pages = Self.pages.filter { ($0.feature.map(app.has) ?? true) && Format.matches(query, $0.title) }
                let found = query.isEmpty
                    ? []
                    : Self.groups.map { group in
                        (
                            label: group.label,
                            items: entries.filter { $0.kind == group.kind && Format.matches(query, $0.title, $0.detail, $0.keywords) }
                                .prefix(group.limit)
                        )
                    }.filter { !$0.items.isEmpty }
                ThemedList {
                    ForEach(found, id: \.label) { group in
                        Section(group.label) {
                            ForEach(group.items) { entry in
                                Button { open(entry.href) } label: {
                                    Label {
                                        RowText(entry.title, entry.detail)
                                    } icon: {
                                        Image(systemName: icon(entry.kind))
                                    }
                                }
                            }
                        }
                    }
                    if !pages.isEmpty {
                        Section(query.isEmpty ? "Go To" : "Pages") {
                            ForEach(query.isEmpty ? pages : Array(pages.prefix(4)), id: \.href) { page in
                                Button { open(page.href) } label: { Label(page.title, systemImage: "arrow.right") }
                            }
                        }
                    }
                    if found.isEmpty, pages.isEmpty {
                        EmptyRow(title: "Nothing Found", message: "Nothing matches “\(query)”.", icon: "magnifyingglass")
                    }
                }
            }
            .searchable(text: $query, isPresented: $isSearching, placement: .navigationBarDrawer(displayMode: .always), prompt: prompt)
            .autocorrectionDisabled()
            .navigationTitle("Search")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
    }

    private var prompt: String {
        ["Galleries", app.has(.jobs) ? "jobs" : nil, app.has(.invoices) ? "invoices" : nil, app.has(.jobs) || app.has(.invoices) ? "clients" : nil]
            .compactMap { $0 }.formatted(.list(type: .and).locale(Format.locale))
    }

    private func icon(_ kind: String) -> String {
        switch kind {
        case "job": "briefcase"
        case "invoice": "sterlingsign.circle"
        case "client": "person"
        default: "photo.on.rectangle.angled"
        }
    }

    private func open(_ href: String) {
        guard let site = app.account?.url, let url = URL(string: href, relativeTo: site)?.absoluteURL else { return }
        dismiss()
        router.open(url)
    }
}

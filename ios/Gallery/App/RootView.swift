import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.horizontalSizeClass) private var width

    var body: some View {
        @Bindable var router = router
        Group {
            if app.account == nil {
                ConnectView()
            } else if app.session == nil {
                OpeningView()
            } else if width == .compact {
                TabsView()
            } else {
                SidebarView()
            }
        }
        // Bars read their font when they're made, so a new one means making them again.
        .id(app.look == 0 ? 0 : (FontStore.heading ?? "").hashValue)
        .environment(\.palette, app.palette)
        .tint(app.palette.tint)
        .preferredColorScheme(app.colorScheme)
        .sheet(item: $router.editor) { editor in
            EditorSheet(editor: editor)
                .environment(\.palette, app.palette)
                .tint(app.palette.tint)
        }
    }
}

/// The first moments after signing in on another device's copy of the app, or a wiped cache.
private struct OpeningView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette
    @State private var failed = false

    var body: some View {
        ZStack {
            palette.background.ignoresSafeArea()
            if failed {
                ContentUnavailableView {
                    Label("Couldn’t Reach the Site", systemImage: "wifi.slash")
                } description: {
                    Text(app.account?.url.host() ?? "")
                } actions: {
                    Button("Try Again") { Task { await open() } }.buttonStyle(.glassProminent)
                    Button("Sign Out") { Task { await app.signOut() } }
                }
            } else {
                ProgressView()
            }
        }
        .task { await open() }
    }

    private func open() async {
        failed = false
        await app.refresh()
        failed = app.session == nil
    }
}

private struct EditorSheet: View {
    var editor: Editor

    var body: some View {
        switch editor {
        case .newAlbum(let job): NewAlbumSheet(jobId: job)
        case .newJob: NewJobSheet()
        case .newInvoice(let job, let from): NewInvoiceSheet(jobId: job, fromId: from)
        case .search: SearchSheet()
        }
    }
}

// MARK: iPhone

private struct TabsView: View {
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router

    var body: some View {
        let tabs = Router.tabs(app.has)
        TabView(
            selection: Binding { router.tab(in: tabs) } set: { router.choose(tab: $0, in: tabs) }
        ) {
            ForEach(tabs) { tab in
                Tab(tab == .dashboard ? "Home" : tab.label, systemImage: tab.icon, value: tab) {
                    NavigationStack(path: router.path(for: tab, in: tabs)) {
                        SectionView(section: tab, tabs: tabs)
                            .navigationDestination(for: Route.self) { RouteView(route: $0) }
                    }
                }
                .badge(badge(tab, tabs))
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
    }

    private func badge(_ tab: AppSection, _ tabs: [AppSection]) -> Int {
        guard let badges = app.session?.badges else { return 0 }
        switch tab {
        case .enquiries: return badges.unreadEnquiries
        case .more:
            let enquiries = tabs.contains(.enquiries) || !app.has(.enquiries) ? 0 : badges.unreadEnquiries
            return enquiries + badges.openErrors + (badges.updateAvailable ? 1 : 0)
        default: return 0
        }
    }
}

struct SectionView: View {
    var section: AppSection
    var tabs: [AppSection] = []

    var body: some View {
        switch section {
        case .dashboard: DashboardView()
        case .albums: AlbumsView()
        case .jobs: JobsView()
        case .enquiries: EnquiriesView()
        case .invoices: InvoicesView()
        case .analytics: AnalyticsView()
        case .lightroom: LightroomView()
        case .devices: DevicesView()
        case .widgets: WidgetsView()
        case .mcp: MCPView()
        case .settings: SettingsView()
        case .more: MoreView(tabs: tabs)
        }
    }
}

struct RouteView: View {
    var route: Route

    var body: some View {
        switch route {
        case .section(let section): SectionView(section: section)
        case .album(let id): AlbumView(id: id)
        case .albumInsights(let id): AlbumInsightsView(id: id)
        case .albumMaintenance(let id): AlbumMaintenanceView(id: id)
        case .job(let id): JobView(id: id)
        case .calendar: CalendarFeedView()
        case .invoice(let id): InvoiceView(id: id)
        case .taxYear: TaxYearView()
        case .invoiceSettings: InvoiceSettingsView()
        case .settings(let page): SettingsPageView(page: page)
        case .error(let id): ErrorReportView(id: id)
        case .homepage: PublicHomeView()
        case .gallery(let slug, let preview): PublicGalleryView(slug: slug, preview: preview)
        }
    }
}

/// Everything that isn't a tab.
private struct MoreView: View {
    var tabs: [AppSection]
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router

    var body: some View {
        ThemedList {
            if let session = app.session {
                Section {
                    NavigationLink(value: Route.homepage) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(session.title).font(.heading(20))
                                Text(app.account?.url.host() ?? "").font(.footnote).foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "globe")
                        }
                    }
                } footer: {
                    Text("Your site, as visitors see it.")
                }
            }
            Section("Work") {
                ForEach(AppSection.work.filter { !tabs.contains($0) && ($0.feature.map(app.has) ?? true) }, content: row)
            }
            Section("Apps") { ForEach(AppSection.apps.filter { $0.feature.map(app.has) ?? true }, content: row) }
            Section { row(.settings) }
        }
        .navigationTitle("More")
        .toolbar { SearchButton() }
    }

    private func row(_ section: AppSection) -> some View {
        NavigationLink(value: Route.section(section)) { Label(section.label, systemImage: section.icon) }
            .badge(app.badge(section))
    }
}

extension AppModel {
    func badge(_ section: AppSection) -> Int {
        guard let badges = session?.badges else { return 0 }
        switch section {
        case .enquiries: return badges.unreadEnquiries
        case .settings: return badges.openErrors + (badges.updateAvailable ? 1 : 0)
        default: return 0
        }
    }
}

struct SearchButton: ToolbarContent {
    @Environment(Router.self) private var router
    var body: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button("Search", systemImage: "magnifyingglass") { router.editor = .search }
        }
    }
}

// MARK: iPad

private struct SidebarView: View {
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette

    private var section: AppSection { router.section == .more ? .dashboard : router.section }

    var body: some View {
        NavigationSplitView {
            List(selection: Binding<AppSection?> { section } set: { if let chosen = $0 { router.show(chosen) } }) {
                row(.dashboard)
                Section("Work") { ForEach(AppSection.work.filter(isOn), content: row) }
                Section("Apps") { ForEach(AppSection.apps.filter(isOn), content: row) }
                Section { row(.settings) }
            }
            .navigationTitle(app.session?.title ?? "Gallery")
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button("Search", systemImage: "magnifyingglass") { router.editor = .search }
                    Button("View Site", systemImage: "globe") { router.open(.homepage) }
                }
            }
        } detail: {
            NavigationStack(path: router.path(for: section)) {
                SectionView(section: section).navigationDestination(for: Route.self) { RouteView(route: $0) }
            }
            .id(section)
        }
    }

    private func isOn(_ section: AppSection) -> Bool { section.feature.map(app.has) ?? true }

    private func row(_ section: AppSection) -> some View {
        Label(section.label, systemImage: section.icon).badge(app.badge(section)).tag(section)
    }
}

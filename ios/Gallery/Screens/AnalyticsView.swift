import SwiftUI

struct AnalyticsView: View {
    @State private var period: String?
    @State private var tab: Tab?
    @State private var isCustom = false
    @State private var custom: (from: String, to: String)?
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette

    enum Tab: String, CaseIterable {
        case income, clients, galleries, portfolio
    }

    private var tabs: [Tab] {
        Tab.allCases.filter { $0 == .income ? app.has(.invoices) : $0 == .clients ? app.has(.jobs) : true }
    }
    private var shown: Tab { tab.flatMap { tabs.contains($0) ? $0 : nil } ?? tabs[0] }
    private var path: String {
        if let custom { return "analytics?from=\(custom.from)&to=\(custom.to)" }
        return "analytics" + (period.map { "?period=\($0)" } ?? "")
    }

    var body: some View {
        ResourceView(path, as: AnalyticsData.self) { data in
            ThemedList {
                Section {
                    Picker("Show", selection: Binding { shown } set: { tab = $0 }) {
                        ForEach(tabs, id: \.self) { tab in Text(label(tab)).tag(tab) }
                    }
                    .pickerStyle(.segmented)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                } footer: {
                    Text("\(Format.shortDay(data.insights.range.from)) – \(Format.shortDay(data.insights.range.to))")
                }
                switch shown {
                case .income: IncomeTab(info: data.insights)
                case .clients: ClientsTab(business: data.business)
                case .galleries: GalleriesTab(info: data.insights.gallery, audience: data.audience)
                case .portfolio: PortfolioTab(audience: data.audience)
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        ForEach(data.presets) { preset in
                            Button {
                                custom = nil
                                period = preset.id
                            } label: {
                                let title = preset.id.hasPrefix("academic") ? "Academic year \(preset.label)" : preset.label
                                if data.insights.range.period == preset.id { Label(title, systemImage: "checkmark") } else { Text(title) }
                            }
                        }
                        Divider()
                        Button("Custom…", systemImage: "calendar") { isCustom = true }
                    } label: {
                        Label("Period", systemImage: "calendar")
                    }
                }
            }
            .sheet(isPresented: $isCustom) {
                PeriodSheet(from: data.insights.range.from, to: data.insights.range.to) { custom = ($0, $1) }
            }
        }
        .navigationTitle("Analytics")
        .onChange(of: router.filters[.analytics], initial: true) { _, wanted in
            if let wanted = wanted.flatMap(Tab.init(rawValue:)) { tab = wanted }
            router.filters[.analytics] = nil
        }
    }

    private func label(_ tab: Tab) -> String {
        switch tab {
        case .income: "Income"
        case .clients: app.has(.invoices) ? "Clients" : "Jobs"
        case .galleries: "Galleries"
        case .portfolio: "Portfolio"
        }
    }
}

private struct PeriodSheet: View {
    @State var from: String
    @State var to: String
    var choose: (String, String) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm(title: "Custom Period", action: "Show", canSave: from <= to) {
            choose(from, to)
            dismiss()
        } content: {
            Section {
                DayField("From", day: $from, optional: false)
                DayField("To", day: $to, optional: false)
            }
        }
        .presentationDetents([.medium])
    }
}

/// “Under an hour”, “5 hours”, “3 days”.
private func span(_ hours: Double?) -> String {
    guard let hours else { return "—" }
    if hours < 1 { return "Under an hour" }
    return hours < 48 ? Format.plural(Int(hours.rounded()), "hour") : Format.plural(Int((hours / 24).rounded()), "day")
}
private func percent(_ value: Double?) -> String { value.map { "\(Money.quantity($0))%" } ?? "—" }
private func jobs(_ count: Int) -> String { Format.plural(count, "job") }
private func visits(_ count: Int) -> String { Format.plural(count, "visit") }

private struct IncomeTab: View {
    var info: AnalyticsData.Insights
    @Environment(AppModel.self) private var app

    var body: some View {
        let stats = info.stats
        let hasJobs = app.has(.jobs)
        StatRows(stats: figures(stats, hasJobs))
        Section {
            ChartCard(title: "Income by Month", note: hasJobs ? "By shoot date." : "By invoice date.") {
                ColumnChart(
                    label: "Income by month",
                    series: [
                        .init(label: "Paid", color: 1), .init(label: "Invoiced, awaiting payment", color: 2),
                        .init(label: "Draft invoices, not sent", color: 3), .init(label: "Tentative", color: 4),
                    ],
                    columns: info.monthly.map { month in
                        .init(
                            id: month.key, short: month.short, long: month.long,
                            values: [month.values.paid, month.values.invoiced, month.values.booked, month.values.tentative],
                            note: hasJobs && month.jobs > 0 ? jobs(month.jobs) : nil, isMuted: month.future)
                    }, empty: hasJobs ? "No jobs or invoices in this period yet." : "No invoices in this period yet.", height: 240,
                    format: Money.format, axisFormat: Money.pounds)
            }
        }
        Section("Top Clients") { BarList(items: info.byClient, empty: "No income in this period yet.", format: Money.pounds) }
        Section("Billed To") { BarList(items: info.byBilling, empty: "No income in this period yet.", format: Money.pounds) }
    }

    private func figures(_ stats: AnalyticsData.Insights.Stats, _ hasJobs: Bool) -> [Stat] {
        var earned = ""
        if let previous = info.previous {
            let change = stats.paid - previous.paid
            earned = change == 0 ? "Same as \(previous.label)" : "\(change > 0 ? "+" : "−")\(Money.pounds(abs(change))) vs \(previous.label)"
        }
        var list = [
            Stat(label: "Earned", value: Money.pounds(stats.paid), note: earned),
            Stat(label: "Awaiting payment", value: Money.pounds(stats.invoiced), note: "Invoiced, not yet paid"),
            Stat(
                label: "Booked", value: Money.pounds(stats.booked),
                note: hasJobs
                    ? Format.list(jobs(stats.jobs), stats.tentative > 0 ? "\(Money.pounds(stats.tentative)) tentative" : nil)
                    : "Draft invoices, not sent"),
        ]
        if hasJobs {
            list.append(Stat(label: "Average job", value: stats.jobs > 0 ? Money.pounds(stats.averageJob ?? 0) : "—", note: "Confirmed jobs"))
        }
        list.append(
            Stat(
                label: "Time to get paid", value: stats.daysToPayment.map { Format.plural(Int($0.rounded()), "day") } ?? "—",
                note: "Average, invoice to payment"))
        return list
    }
}

private struct ClientsTab: View {
    var business: AnalyticsData.Business
    @Environment(AppModel.self) private var app

    var body: some View {
        let hasInvoices = app.has(.invoices)
        StatRows(stats: figures(hasInvoices))
        if app.has(.enquiries) {
            Section {
                BarList(items: funnel, empty: "No enquiries in this period.", format: Format.number)
            } header: {
                Text("Enquiries")
            } footer: {
                Text(enquiryNote(hasInvoices))
            }
        }
        Section("How Far Ahead") {
            BarList(items: business.leadTime.buckets, empty: "No jobs booked ahead in this period.", format: jobs)
        }
        Section {
            ChartCard(title: "Busiest Months") {
                ColumnChart(
                    label: "Jobs by month of the year", series: [.init(label: "Jobs", color: 1)],
                    columns: business.seasonality.months.map {
                        .init(
                            id: $0.key, short: String($0.label.prefix(3)), long: $0.label, values: [$0.jobs],
                            note: hasInvoices && $0.money > 0 ? "\(Money.pounds($0.money)) booked" : nil)
                    }, empty: "No jobs in this period.", format: jobs)
            }
            ChartCard(title: "Busiest Days") {
                ColumnChart(
                    label: "Jobs by day of the week", series: [.init(label: "Jobs", color: 2)],
                    columns: business.seasonality.weekdays.map { .init(id: $0.key, short: $0.label, long: $0.label, values: [$0.jobs]) },
                    empty: "No jobs in this period.", format: jobs)
            }
        }
        if hasInvoices {
            Section {
                BarList(items: business.hourly.byClient, empty: "No jobs with both times and a fee in this period.") { "\(Money.pounds($0))/h" }
            } header: {
                Text("Per Hour, by Client")
            } footer: {
                Text(business.hourly.hours > 0 ? "\(Money.quantity(business.hourly.hours)) hours" : "Give jobs an end time to see this.")
            }
        }
        Section {
            ChartCard(title: "New and Returning Clients", note: "By academic year.") {
                ColumnChart(
                    label: "New and returning clients by academic year",
                    series: [.init(label: "New", color: 2), .init(label: "Returning", color: 1)],
                    columns: business.clients.byYear.map {
                        .init(id: $0.key, short: $0.label, long: "Academic year \($0.label)", values: [$0.new, $0.returning])
                    }, empty: "No confirmed jobs yet.", format: { Format.plural($0, "client") })
            }
        }
    }

    private func figures(_ hasInvoices: Bool) -> [Stat] {
        let clients = business.clients
        let enquiries = business.enquiries
        var list: [Stat] = []
        if hasInvoices {
            list = [
                Stat(
                    label: "Per hour", value: business.hourly.rate.map(Money.pounds) ?? "—",
                    note: business.hourly.jobs > 0 ? "Over \(jobs(business.hourly.jobs)) with times and a fee" : "Jobs need an end time and a fee"),
                Stat(
                    label: "Returning clients", value: percent(clients.returningShare),
                    note: "Of income · \(clients.returning) of \(Format.plural(clients.clients, "client"))"),
            ]
        } else {
            list = [
                Stat(
                    label: "Returning clients", value: Format.number(clients.returning),
                    note: "Of \(Format.plural(clients.clients, "client")) in this period")
            ]
        }
        list.append(
            Stat(
                label: "Booked ahead", value: business.leadTime.medianDays.map { Format.plural($0, "day") } ?? "—",
                note: "Typical time from adding a job to the shoot"))
        if app.has(.enquiries) {
            list.append(
                Stat(
                    label: "Enquiries that go ahead", value: enquiries.received > 0 ? share(enquiries.confirmed) ?? "—" : "—",
                    note: enquiries.received > 0
                        ? "\(enquiries.confirmed) of \(Format.plural(enquiries.received, "enquiry", "enquiries"))"
                        : "No enquiries in this period"))
        }
        return list
    }

    /// Against the enquiries received, which is what the share means here.
    private func share(_ count: Int) -> String? {
        let all = business.enquiries.received
        return all > 0 ? "\(Int((Double(count) / Double(all) * 100).rounded()))%" : nil
    }

    private var funnel: [Share] {
        let e = business.enquiries
        guard e.received > 0 else { return [] }
        return [
            Share(key: "received", label: "Enquiries received", value: e.received),
            Share(key: "read", label: "Opened", value: e.read, note: share(e.read)),
            Share(key: "jobs", label: "Made into jobs", value: e.jobs, note: share(e.jobs)),
            Share(key: "confirmed", label: "Went ahead", value: e.confirmed, note: share(e.confirmed)),
        ] + (app.has(.invoices) ? [Share(key: "paid", label: "Paid", value: e.paid, note: share(e.paid))] : [])
    }

    private func enquiryNote(_ hasInvoices: Bool) -> String {
        [
            business.enquiries.hoursToRead.map { "Typically opened \(span($0).lowercased()) after arriving." },
            hasInvoices && business.enquiries.value > 0 ? "The jobs they became are worth \(Money.pounds(business.enquiries.value))." : nil,
        ].compactMap { $0 }.joined(separator: " ")
    }
}

private struct GalleriesTab: View {
    var info: AnalyticsData.Insights.Galleries
    var audience: AnalyticsData.Audience
    @Environment(\.palette) private var palette

    var body: some View {
        let delivery = audience.delivery
        StatRows(stats: [
            Stat(
                label: "Opened", value: delivery.published > 0 ? "\(delivery.opened) of \(delivery.published)" : "—",
                note: "Galleries published in this period"),
            Stat(label: "First view", value: span(delivery.hoursToView), note: "Typically, after publishing"),
            Stat(label: "First download", value: span(delivery.hoursToDownload), note: "Typically, after publishing"),
            Stat(
                label: "Visits that download", value: percent(delivery.downloadRate),
                note: delivery.downloadRateSince.map { "Recorded since \(Format.shortDay($0))" } ?? "Recorded from now on"),
        ])
        if !delivery.unopened.isEmpty {
            Section("Not Opened Yet") {
                ForEach(delivery.unopened) { album in
                    NavigationLink(value: Route.album(album.id)) {
                        RowText(album.title, "Published \(Format.shortDay(String(album.publishedAt.prefix(10))))")
                    }
                }
            }
        }
        Section {
            StatRow(label: "Views", value: info.totals.views)
            StatRow(label: "Photos downloaded", value: info.totals.photos)
            StatRow(label: "Full albums downloaded", value: info.totals.albums)
        } header: {
            Text("Galleries")
        } footer: {
            if let since = info.trackingSince { Text("Since \(Format.shortDay(since))") }
        }
        Section {
            ChartCard(title: "Views", note: "Each week.") {
                if info.weeks.count < 2 {
                    quiet("A chart appears after the first two weeks of visits.")
                } else {
                    DailyChart(points: info.weeks.map { ($0.key, $0.views) }, unit: "Views")
                }
            }
            ChartCard(title: "Photo Downloads", note: "Each week.") {
                if info.weeks.count < 2 {
                    quiet("A chart appears after the first two weeks of downloads.")
                } else {
                    DailyChart(points: info.weeks.map { ($0.key, $0.photos) }, unit: "Photos downloaded", series: 2)
                }
            }
        }
        Section("Most Viewed Albums") {
            BarList(
                items: info.top.map { album in
                    Share(
                        key: String(album.id), label: album.title, value: album.views,
                        note: Format.list(
                            "\(Format.plural(album.photos, "photo")) downloaded",
                            album.albums > 0 ? Format.plural(album.albums, "full download") : nil))
                }, empty: "No gallery visits in this period yet.", format: { Format.plural($0, "view") })
        }
        Section {
            BarList(
                items: audience.galleries.sources,
                empty: audience.trafficSince == nil ? "Sources are recorded from now on." : "No gallery visits in this period.", format: visits)
        } header: {
            Text("Where Visits Come From")
        } footer: {
            Text("Add ?ref=instagram to a link to name its source.")
        }
        Section("Devices") {
            BarList(
                items: audience.galleries.devices, series: 2,
                empty: audience.trafficSince == nil ? "Devices are recorded from now on." : "No gallery visits in this period.", format: visits)
        }
        Section("Favourite Photos of All Time") {
            if audience.favourites.isEmpty {
                quiet("Photos opened in the viewer are counted from now on.")
            } else {
                FavouriteGrid(photos: audience.favourites, showsAlbum: true)
            }
        }
    }

    private func quiet(_ text: String) -> some View { Text(text).font(.subheadline).foregroundStyle(palette.muted) }
}

private struct StatRow: View {
    var label: String
    var value: Int
    var body: some View { LabeledContent(label) { Text(Format.number(value)).monospacedDigit() } }
}

private struct PortfolioTab: View {
    var audience: AnalyticsData.Audience
    @Environment(AppModel.self) private var app

    var body: some View {
        let portfolio = audience.portfolio
        let hasEnquiries = app.has(.enquiries)
        StatRows(
            stats: [
                Stat(
                    label: "Homepage views", value: Format.number(portfolio.views),
                    note: audience.trafficSince.map { "Recorded since \(Format.shortDay($0))" } ?? "Recorded from now on")
            ]
                + (hasEnquiries
                    ? [
                        Stat(label: "Enquiries", value: Format.number(portfolio.enquiries), note: "From the homepage form"),
                        Stat(label: "Enquiry rate", value: percent(portfolio.conversion), note: "Enquiries per homepage view"),
                    ] : []))
        Section {
            ChartCard(title: "Homepage Views") {
                ColumnChart(
                    label: "Homepage views by month", series: [.init(label: "Views", color: 1)],
                    columns: portfolio.months.map { month in
                        let day = "\(month.month)-01"
                        return .init(
                            id: month.month, short: Format.month(day), long: "\(Format.month(day)) \(month.month.prefix(4))", values: [month.views],
                            note: hasEnquiries && month.enquiries > 0 ? Format.plural(month.enquiries, "enquiry", "enquiries") : nil)
                    }, empty: "Homepage views are recorded from now on.", format: { Format.plural($0, "view") })
            }
        }
        Section("Where Visits Come From") {
            BarList(items: portfolio.sources, empty: "No homepage visits recorded in this period.", format: visits)
        }
        Section("Devices") {
            BarList(items: portfolio.devices, series: 2, empty: "No homepage visits recorded in this period.", format: visits)
        }
    }
}

import SwiftUI

struct DashboardView: View {
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @State private var width: CGFloat = 0

    var body: some View {
        ResourceView("dashboard", as: Dashboard.self) { data in
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    if app.has(.invoices), let money = data.money { StatGrid(stats: stats(money)) }
                    if width < 760 {
                        attention(data)
                        if app.has(.jobs) { comingUp(data) }
                        activity(data.activity)
                    } else {
                        HStack(alignment: .top, spacing: 24) {
                            VStack(spacing: 28) {
                                attention(data)
                                if app.has(.jobs) { comingUp(data) }
                            }
                            VStack(spacing: 28) { activity(data.activity) }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
            }
            // The room beside the sidebar, which an iPad on its side has and one upright hasn't.
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        }
        .navigationTitle(app.session?.title ?? "Dashboard")
        .toolbar {
            SearchButton()
            ToolbarItem(placement: .topBarTrailing) {
                Menu("New", systemImage: "plus") {
                    if app.has(.jobs) { Button("New Job", systemImage: "briefcase") { router.editor = .newJob } }
                    if app.has(.invoices) {
                        Button("New Invoice", systemImage: "sterlingsign.circle") { router.editor = .newInvoice(job: nil, from: nil) }
                    }
                    Button("New Album", systemImage: "photo.on.rectangle.angled") { router.editor = .newAlbum(job: nil) }
                }
            }
        }
    }

    private func stats(_ money: Dashboard.MoneyStats) -> [Stat] {
        let month = Date.now.formatted(.dateTime.month(.wide).locale(Format.locale))
        return [
            Stat(label: "Outstanding", value: Money.format(money.outstanding), note: Format.plural(money.unpaidCount, "invoice")) {
                router.show(.invoices, filter: "unpaid")
            },
            Stat(
                label: "Overdue", value: Money.format(money.overdue), note: Format.plural(money.overdueCount, "invoice"),
                isDanger: money.overdueCount > 0
            ) { router.show(.invoices, filter: "overdue") },
            Stat(label: "Paid in \(month)", value: Money.format(money.paidThisMonth), note: Format.plural(money.paidThisMonthCount, "invoice")) {
                router.show(.invoices, filter: "paid")
            },
            Stat(label: "Paid in \(money.taxYear)", value: Money.format(money.paidThisTaxYear), note: "This tax year") {
                router.open(.taxYear)
            },
        ]
    }

    // MARK: Needs attention

    private func attention(_ data: Dashboard) -> some View {
        let attention = data.attention
        let count = attention.overdue.count + attention.deliver.count + attention.invoice.count + attention.unopened.count
        return Panel("Needs Attention", note: count > 0 ? Format.plural(count, "thing") : nil) {
            if attention.isEmpty {
                ContentUnavailableView("All Caught Up", systemImage: "checkmark.circle", description: Text(caughtUp))
            } else {
                AttentionGroup(title: "Overdue invoices", stage: .overdue, items: attention.overdue) {
                    router.show(.invoices, filter: "overdue")
                } row: { invoice in
                    LinkRow(.invoice(invoice.id)) {
                        RowText(
                            invoice.billToName.isEmpty ? invoice.jobs.first?.title ?? "No client" : invoice.billToName,
                            "\(Format.invoice(invoice.number)) · due \(Format.shortDay(invoice.dueDate))")
                        Text(Money.format(invoice.total)).monospacedDigit()
                    }
                }
                AttentionGroup(title: "To deliver", stage: .deliver, items: attention.deliver) {
                    router.show(.jobs, filter: "deliver")
                } row: { job in
                    LinkRow(.job(job.id)) {
                        RowText(job.name, Format.list(Format.jobDate(job.startsAt).day, job.client))
                        Text(job.albums.isEmpty ? "No gallery yet" : "Gallery linked").font(.footnote).foregroundStyle(palette.muted)
                    }
                }
                AttentionGroup(title: "To invoice", stage: .invoice, items: attention.invoice) {
                    router.show(.jobs, filter: "invoice")
                } row: { job in
                    let draft = job.invoices.first { $0.state == .draft }
                    LinkRow(.job(job.id)) {
                        RowText(job.name, Format.list(Format.jobDate(job.startsAt).day, job.client))
                        Button(draft == nil ? "Create Invoice" : "Send Draft") {
                            if let draft { router.push(.invoice(draft.id)) } else { router.editor = .newInvoice(job: job.id, from: nil) }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    }
                }
                AttentionGroup(title: "Not opened yet", stage: .deliver, items: attention.unopened) {
                    if app.has(.analytics) { router.show(.analytics, filter: "galleries") } else { router.show(.albums) }
                } row: { album in
                    LinkRow(.album(album.id)) {
                        RowText(album.title, "Published \(Format.shortDay(String(album.publishedAt.prefix(10)))), no visits yet")
                        Button("Check Link") { router.push(.gallery(slug: album.slug, preview: true)) }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                    }
                }
            }
        }
    }

    private var caughtUp: String {
        switch (app.has(.jobs), app.has(.invoices)) {
        case (true, true): "Nothing to deliver, invoice, chase or check on."
        case (true, false): "Nothing to deliver or check on."
        case (false, true): "Nothing to chase or check on."
        case (false, false): "No galleries waiting to be opened."
        }
    }

    // MARK: Coming up

    private func comingUp(_ data: Dashboard) -> some View {
        Panel("Coming Up", note: "Next \(data.aheadDays) days") {
            ForEach(data.comingUp) { job in
                LinkRow(.job(job.id)) {
                    DayTile(day: job.startsAt)
                    RowText(
                        job.name,
                        Format.list(
                            Format.relativeDay(job.startsAt), Format.jobDate(job.startsAt, job.endsAt).time, job.client, job.location))
                    if job.status == "tentative" { Badge("Tentative", .warning) }
                }
            }
            if data.comingUp.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("A quiet fortnight").font(.heading(20))
                    if let next = data.nextAfter {
                        Text("Nothing booked in the next \(data.aheadDays) days.").foregroundStyle(palette.muted)
                        NavigationLink("Next up: \(next.name), \(Format.jobDate(next.startsAt).day)", value: Route.job(next.id))
                    } else {
                        Text("No upcoming jobs.").foregroundStyle(palette.muted)
                    }
                }
                .font(.subheadline)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
            }
        }
    }

    // MARK: Gallery activity

    private func activity(_ activity: Dashboard.Activity) -> some View {
        Panel("Gallery Activity", note: "Last 7 days") {
            HStack(alignment: .top, spacing: 12) {
                figure("Views", activity.week.views, activity.previousWeek.views)
                figure("Photo downloads", activity.week.photoDownloads, activity.previousWeek.photoDownloads)
                figure("Album downloads", activity.week.albumDownloads, activity.previousWeek.albumDownloads)
            }
            .padding(16)
            PanelHeading("Most visited")
            if activity.top.isEmpty {
                Text("No visits this week.").font(.subheadline).foregroundStyle(palette.muted).padding(.horizontal, 16).padding(.bottom, 12)
            }
            ForEach(activity.top) { album in
                LinkRow(.album(album.id)) {
                    RowText(
                        album.title,
                        "\(Format.plural(album.views, "view")) · \(Format.plural(album.photoDownloads + album.albumDownloads, "download"))")
                }
            }
            if !activity.recent.isEmpty {
                PanelHeading("Recently added", action: "All Galleries") { router.show(.albums) }
                ForEach(activity.recent) { album in
                    LinkRow(.album(album.id)) {
                        PhotoTile(image: album.cover, size: .small, corner: 8).frame(width: 44)
                        RowText(album.title, Format.plural(album.count ?? 0, "photo"))
                    }
                }
            }
            Text(
                "All time: \(Format.plural(activity.totals.albums, "album")) · \(Format.plural(activity.totals.photos, "photo")) (\(Format.bytes(activity.totals.bytes))) · \(Format.plural(activity.totals.views, "view")) · \(Format.plural(activity.totals.photoDownloads + activity.totals.albumDownloads, "download"))."
            )
            .font(.footnote)
            .foregroundStyle(palette.muted)
            .padding(16)
        }
    }

    private func figure(_ label: String, _ now: Int, _ before: Int) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(palette.muted)
            Text(Format.number(now)).font(.heading(24))
            Text(Format.change(now, before)).font(.caption2).foregroundStyle(palette.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

extension Format {
    /// “Today”, “Tomorrow”, “In 3 days”.
    static func relativeDay(_ day: String?) -> String? {
        guard let day else { return nil }
        let away = days(from: today(), to: day)
        return away == 0 ? "Today" : away == 1 ? "Tomorrow" : away == -1 ? "Yesterday" : away > 0 ? "In \(away) days" : "\(-away) days ago"
    }

    static func change(_ now: Int, _ before: Int) -> String {
        guard before > 0 else { return now > 0 ? "New this week" : "" }
        let percent = Int((Double(now - before) / Double(before) * 100).rounded())
        return percent == 0 ? "Same as last week" : "\(percent > 0 ? "+" : "−")\(abs(percent))% on last week"
    }
}

// MARK: Pieces of the dashboard

struct Panel<Content: View>: View {
    var title: String
    var note: String?
    @ViewBuilder var content: Content
    @Environment(\.palette) private var palette

    init(_ title: String, note: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.note = note
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.heading(22)).accessibilityAddTraits(.isHeader)
                Spacer()
                if let note { Text(note).font(.footnote).foregroundStyle(palette.muted) }
            }
            .padding(.horizontal, 4)
            VStack(alignment: .leading, spacing: 0) { content }
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(palette.card, in: .rect(cornerRadius: 20))
        }
    }
}

struct PanelHeading: View {
    var title: String
    var action: String?
    var run: () -> Void = {}
    @Environment(\.palette) private var palette

    init(_ title: String, action: String? = nil, run: @escaping () -> Void = {}) {
        self.title = title
        self.action = action
        self.run = run
    }

    var body: some View {
        HStack {
            Text(title).font(.subheadline.weight(.medium)).foregroundStyle(palette.muted).accessibilityAddTraits(.isHeader)
            Spacer()
            if let action { Button(action, action: run).font(.subheadline) }
        }
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 4)
    }
}

/// A row that opens a page, and can hold a button of its own.
struct LinkRow<Content: View>: View {
    var route: Route
    @ViewBuilder var content: Content
    @Environment(Router.self) private var router

    init(_ route: Route, @ViewBuilder content: () -> Content) {
        self.route = route
        self.content = content()
    }

    var body: some View {
        HStack(spacing: 12) { content }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(.rect)
            .onTapGesture { router.push(route) }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
    }
}

struct RowText: View {
    var title: String
    var detail: String
    @Environment(\.palette) private var palette
    init(_ title: String, _ detail: String) {
        self.title = title
        self.detail = detail
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).foregroundStyle(palette.text).lineLimit(2)
            if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(palette.muted).lineLimit(2) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct AttentionGroup<Item: Identifiable, Row: View>: View {
    var title: String
    var stage: Stage
    var items: [Item]
    var viewAll: () -> Void
    @ViewBuilder var row: (Item) -> Row
    @Environment(\.palette) private var palette
    private let limit = 5

    var body: some View {
        if !items.isEmpty {
            HStack(spacing: 8) {
                Circle().fill(palette.stage(stage)).frame(width: 9, height: 9).accessibilityHidden(true)
                Text(title).font(.subheadline.weight(.medium)).accessibilityAddTraits(.isHeader)
                Text("\(items.count)").font(.subheadline).foregroundStyle(palette.muted)
                Spacer()
                Button(items.count > limit ? "and \(items.count - limit) more" : "View All", action: viewAll).font(.subheadline)
            }
            .padding(.horizontal, 16)
            .padding(.top, 14)
            .padding(.bottom, 2)
            ForEach(items.prefix(limit)) { row($0) }
        }
    }
}

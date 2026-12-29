import SwiftUI

struct JobsView: View {
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @State private var query = ""
    @State private var filter = Filter.active

    enum Filter: String, CaseIterable {
        case active, upcoming, deliver, invoice, unpaid, all

        var label: String {
            switch self {
            case .active: "Active"
            case .upcoming: "Upcoming"
            case .deliver: "To deliver"
            case .invoice: "To invoice"
            case .unpaid: "Unpaid"
            case .all: "All"
            }
        }

        func matches(_ job: Job, invoices: Bool) -> Bool {
            switch self {
            // Done once it's happened, been delivered and (with invoices) been paid.
            case .active: job.status != "cancelled" && !((!invoices || job.payment == "paid") && job.delivered && !job.upcoming)
            case .upcoming: job.status != "cancelled" && job.upcoming
            case .deliver: job.status == "confirmed" && !job.delivered && !job.upcoming
            case .invoice: job.status == "confirmed" && (job.payment == "not-invoiced" || job.payment == "draft")
            case .unpaid: job.status == "confirmed" && job.payment != "paid"
            case .all: true
            }
        }
    }

    var body: some View {
        let invoicing = app.has(.invoices)
        ResourceView("jobs", as: JobList.self) { data in
            let matching = data.bookings.filter { job in
                Format.matches(
                    query,
                    in: [job.title, job.client, job.location, job.billingLabel, job.notes] + (invoicing ? job.invoices.map(\.number) : [])
                        + job.albums.map(\.title))
            }
            let filters = Filter.allCases.filter { invoicing || ($0 != .invoice && $0 != .unpaid) }
            let shown = arranged(matching.filter { filter.matches($0, invoices: invoicing) })
            let clashing = clashes(data.bookings)
            ThemedList {
                StatRows(stats: stats(data.stats, invoicing))
                FilterRow(
                    options: filters.map { filter in
                        .init(value: filter, label: filter.label, count: matching.filter { filter.matches($0, invoices: invoicing) }.count)
                    }, selection: $filter)
                if shown.isEmpty {
                    if data.bookings.isEmpty {
                        EmptyRow(title: "No Jobs Yet", message: "Add one, or make one from an enquiry.", icon: "briefcase")
                    } else {
                        EmptyRow(
                            title: "Nothing Here",
                            message: query.isEmpty ? "No jobs match “\(filter.label)”." : "No jobs match “\(query)”.", icon: "magnifyingglass")
                    }
                }
                ForEach(shown) { job in
                    NavigationLink(value: Route.job(job.id)) { JobRow(job: job, clash: clashing[job.id]) }
                        .swipeActions(edge: .leading) {
                            Button(job.delivered ? "Not Delivered" : "Delivered", systemImage: job.delivered ? "arrow.uturn.backward" : "checkmark") {
                                setDelivered(job)
                            }
                            .tint(palette.success)
                        }
                        .contextMenu {
                            Button(job.delivered ? "Mark as Not Delivered" : "Mark as Delivered", systemImage: "checkmark.circle") { setDelivered(job) }
                            if invoicing {
                                Button("New Invoice", systemImage: "sterlingsign.circle") { router.editor = .newInvoice(job: job.id, from: nil) }
                            }
                            ForEach(job.albums) { album in
                                Button("Open “\(album.title)”", systemImage: "photo.on.rectangle.angled") { router.push(.album(album.id)) }
                            }
                        }
                }
                let hidden = matching.count - shown.count
                if !query.isEmpty, hidden > 0 {
                    Button("\(Format.plural(hidden, "more match", "more matches")) in other filters. Search all jobs") { filter = .all }
                }
            }
            .searchable(text: $query, prompt: invoicing ? "Jobs, clients, invoices" : "Jobs and clients")
        }
        .navigationTitle("Jobs")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Calendar Subscription", systemImage: "calendar.badge.plus") { router.push(.calendar) }
            }
            ToolbarItem(placement: .topBarTrailing) { Button("New Job", systemImage: "plus") { router.editor = .newJob } }
        }
        .onChange(of: router.filters[.jobs], initial: true) { _, wanted in
            if let wanted = wanted.flatMap(Filter.init(rawValue:)) { filter = wanted }
            router.filters[.jobs] = nil
        }
    }

    /// Earliest first, but everything runs newest first, so years of history don't bury this term.
    private func arranged(_ jobs: [Job]) -> [Job] {
        filter == .all ? jobs.filter { $0.startsAt == nil } + jobs.filter { $0.startsAt != nil }.reversed() : jobs
    }

    private func clashes(_ jobs: [Job]) -> [Int: String] {
        let all = Dictionary(grouping: jobs.map(\.clash)) { $0.startsAt?.prefix(10) }
        var result: [Int: String] = [:]
        for job in jobs {
            let found = Clash.find(
                id: job.id, startsAt: job.startsAt, endsAt: job.endsAt, status: job.status, among: all[job.startsAt?.prefix(10)] ?? [])
            let titles = found.filter(\.overlap).map(\.job.title)
            if !titles.isEmpty { result[job.id] = titles.joined(separator: ", ") }
        }
        return result
    }

    private func stats(_ stats: JobList.Stats, _ invoicing: Bool) -> [Stat] {
        var list = [
            Stat(label: "Upcoming", value: "\(stats.upcoming)") { filter = .upcoming },
            Stat(label: "To deliver", value: "\(stats.toDeliver)") { filter = .deliver },
        ]
        if invoicing {
            list += [
                Stat(label: "To invoice", value: "\(stats.toInvoice)") { filter = .invoice },
                Stat(label: "Outstanding", value: Money.format(stats.outstanding)) { filter = .unpaid },
                Stat(label: "Paid", value: Money.format(stats.paid)),
            ]
        }
        return list
    }

    private func setDelivered(_ job: Job) {
        Task { await app.setDelivered(job.id, !job.delivered) }
    }
}

extension AppModel {
    func setDelivered(_ id: Int, _ value: Bool) async {
        await perform(value ? "Marked as delivered" : "Marked as not delivered") {
            try await $0.post("jobs/\(id)", ["action": "set-flag", "flag": "delivered", "value": .bool(value)])
        }
    }
}

struct JobRow: View {
    var job: Job
    var clash: String?
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        let when = Format.jobDate(job.startsAt, job.endsAt)
        let stage = job.stage(invoices: app.has(.invoices))
        HStack(spacing: 12) {
            StageBar(color: stage.map(palette.stage) ?? palette.border)
            DayTile(day: job.startsAt)
            VStack(alignment: .leading, spacing: 3) {
                Text(job.name).foregroundStyle(palette.text)
                Text(Format.list(job.startsAt == nil ? "Date TBC" : when.time, job.client, job.location))
                    .font(.footnote).foregroundStyle(palette.muted).lineLimit(2)
                FlowLayout(spacing: 5) {
                    if job.status != "confirmed" {
                        Badge(job.status.capitalized, job.status == "cancelled" ? .danger : .warning)
                    } else if let stage {
                        Text(stage.label).font(.caption).foregroundStyle(palette.stage(stage))
                    }
                    if clash != nil { Badge("Clash", .warning) }
                }
            }
            Spacer(minLength: 0)
            if app.has(.invoices), !job.invoices.isEmpty {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(Money.format(job.total)).font(.subheadline).monospacedDigit()
                    if job.payment == "draft" { Text("Draft").font(.caption).foregroundStyle(palette.muted) }
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityHint(clash.map { "Overlaps \($0)" } ?? "")
    }
}

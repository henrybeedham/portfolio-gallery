import AppIntents
import SwiftUI

// MARK: - Opening things

struct OpenJobIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open Job"
    static let description = IntentDescription("Opens a job in Gallery.", categoryName: "Jobs")
    @Parameter(title: "Job") var target: JobEntity

    @MainActor func perform() async throws -> some IntentResult {
        Router.shared.open(.job(target.id))
        return .result()
    }
}

struct OpenAlbumIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open Album"
    static let description = IntentDescription("Opens an album in Gallery.", categoryName: "Galleries")
    @Parameter(title: "Album") var target: AlbumEntity

    @MainActor func perform() async throws -> some IntentResult {
        Router.shared.open(.album(target.id))
        return .result()
    }
}

struct OpenInvoiceIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open Invoice"
    static let description = IntentDescription("Opens an invoice in Gallery.", categoryName: "Invoices")
    @Parameter(title: "Invoice") var target: InvoiceEntity

    @MainActor func perform() async throws -> some IntentResult {
        Router.shared.open(.invoice(target.id))
        return .result()
    }
}

enum GalleryPage: String, AppEnum {
    case dashboard, albums, jobs, enquiries, invoices, analytics, settings, homepage

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Page"
    static let caseDisplayRepresentations: [GalleryPage: DisplayRepresentation] = [
        .dashboard: "Dashboard", .albums: "Galleries", .jobs: "Jobs", .enquiries: "Enquiries", .invoices: "Invoices",
        .analytics: "Analytics", .settings: "Settings", .homepage: "Homepage",
    ]
}

struct OpenPageIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open Page"
    static let description = IntentDescription("Opens one of Gallery’s pages.")
    @Parameter(title: "Page") var target: GalleryPage

    @MainActor func perform() async throws -> some IntentResult {
        switch target {
        case .homepage: Router.shared.open(.homepage)
        default: AppSection(rawValue: target.rawValue).map { Router.shared.show($0) }
        }
        return .result()
    }
}

// MARK: - Jobs

struct NewJobIntent: AppIntent {
    static let title: LocalizedStringResource = "New Job"
    static let description = IntentDescription("Adds a job to your site.", categoryName: "Jobs", resultValueName: "Job")

    @Parameter(title: "Name", requestValueDialog: "What’s the job called?") var name: String
    @Parameter(title: "Date", kind: .date) var date: DateComponents?
    @Parameter(title: "Start Time", kind: .time) var start: DateComponents?
    @Parameter(title: "End Time", kind: .time) var end: DateComponents?
    @Parameter(title: "Client") var client: String?
    @Parameter(title: "Location") var location: String?
    @Parameter(title: "Tentative", default: false) var isTentative: Bool

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$name) on \(\.$date)") {
            \.$start
            \.$end
            \.$client
            \.$location
            \.$isTentative
        }
    }

    func perform() async throws -> some IntentResult & ReturnsValue<JobEntity> & ProvidesDialog {
        let api = try await IntentSite.api(needing: .jobs)
        let new = try await api.get("jobs/new", as: NewJob.self)
        var form = new.initial
        form.title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        form.client = client ?? ""
        form.location = location ?? ""
        form.date = Self.day(date)
        form.time = date == nil ? "" : Self.clock(start)
        form.endTime = form.time.isEmpty ? "" : Self.clock(end)
        form.status = isTentative ? "tentative" : "confirmed"
        // A client the site has seen before is billed where they were last time.
        form.billingAddressId = new.clients.first { $0.client.lowercased() == form.client.lowercased() }?.billingAddressId ?? form.billingAddressId

        guard let id = try await api.post("jobs", form.body, as: Created.self).id else { throw APIError.unreadable }
        let job = try await api.get("jobs/\(id)", as: JobDetail.self).booking
        await AppModel.shared.changed()
        let when = Format.jobDate(job.startsAt, job.endsAt).day
        return .result(value: JobEntity(job), dialog: when.isEmpty ? "Added \(job.name)." : "Added \(job.name) on \(when).")
    }

    static func day(_ parts: DateComponents?) -> String {
        guard let parts, let date = Calendar.current.date(from: parts) else { return "" }
        return Format.isoDay(date)
    }

    static func clock(_ parts: DateComponents?) -> String {
        guard let hour = parts?.hour else { return "" }
        return String(format: "%02d:%02d", hour, parts?.minute ?? 0)
    }
}

struct NextJobIntent: AppIntent {
    static let title: LocalizedStringResource = "Next Job"
    static let description = IntentDescription("Tells you about the next job in your diary.", categoryName: "Jobs", resultValueName: "Job")

    func perform() async throws -> some IntentResult & ReturnsValue<JobEntity?> & ProvidesDialog & ShowsSnippetView {
        let list = try await IntentSite.load("jobs", as: JobList.self, needing: .jobs)
        let today = Format.today()
        let next = list.bookings
            .filter { $0.status != "cancelled" && ($0.startsAt.map { $0.prefix(10) >= today } ?? false) }
            .min { ($0.startsAt ?? "") < ($1.startsAt ?? "") }
        guard let next, let starts = next.startsAt else {
            return .result(value: nil, dialog: "There are no jobs coming up.", view: JobSnippet(job: nil, palette: await AppModel.shared.palette))
        }
        let days = Format.days(from: today, to: String(starts.prefix(10)))
        let time = Format.clock(starts)
        var words = days == 0 ? "today" : days == 1 ? "tomorrow" : "on \(Format.jobDate(starts).day)"
        if !time.isEmpty { words += " at \(time)" }
        if !next.location.isEmpty { words += ", \(next.location)" }
        return .result(
            value: JobEntity(next), dialog: "Your next job is \(next.name), \(words).",
            view: JobSnippet(job: next, palette: await AppModel.shared.palette))
    }
}

private struct JobSnippet: View {
    var job: Job?
    var palette: Palette

    var body: some View {
        if let job {
            let (day, time) = Format.jobDate(job.startsAt, job.endsAt)
            VStack(alignment: .leading, spacing: 4) {
                Text(job.name).font(.widgetHeading(24)).foregroundStyle(palette.text)
                Text(Format.list(day, time)).foregroundStyle(palette.tint)
                if !job.location.isEmpty { Text(job.location).foregroundStyle(palette.muted) }
                if !job.client.isEmpty { Text(job.client).foregroundStyle(palette.muted) }
            }
            .font(.subheadline)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding()
        }
    }
}

struct MarkDeliveredIntent: AppIntent {
    static let title: LocalizedStringResource = "Mark Job as Delivered"
    static let description = IntentDescription("Ticks a job as delivered, or unticks it.", categoryName: "Jobs")
    @Parameter(title: "Job") var job: JobEntity
    @Parameter(title: "Delivered", default: true) var isDelivered: Bool

    static var parameterSummary: some ParameterSummary { Summary("Set \(\.$job) delivered to \(\.$isDelivered)") }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let api = try await IntentSite.api(needing: .jobs)
        try await api.post("jobs/\(job.id)", ["action": "set-flag", "flag": "delivered", "value": .bool(isDelivered)])
        await AppModel.shared.changed()
        return .result(dialog: isDelivered ? "\(job.title) is delivered." : "\(job.title) isn’t delivered.")
    }
}

// MARK: - Invoices

struct NewInvoiceIntent: AppIntent {
    static let title: LocalizedStringResource = "New Invoice"
    static let description = IntentDescription("Starts an invoice in Gallery, filled in from a job if you choose one.", categoryName: "Invoices")
    static let supportedModes: IntentModes = .foreground
    @Parameter(title: "Job") var job: JobEntity?

    @MainActor func perform() async throws -> some IntentResult {
        Router.shared.editor = .newInvoice(job: job?.id, from: nil)
        return .result()
    }
}

struct MarkPaidIntent: AppIntent {
    static let title: LocalizedStringResource = "Mark Invoice as Paid"
    static let description = IntentDescription("Records that an invoice was paid in full.", categoryName: "Invoices")
    @Parameter(title: "Invoice") var invoice: InvoiceEntity

    static var parameterSummary: some ParameterSummary { Summary("Mark \(\.$invoice) as paid") }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let api = try await IntentSite.api(needing: .invoices)
        try await requestConfirmation(dialog: "Mark invoice \(invoice.number) for \(invoice.client) as paid?")
        try await api.post("invoices/\(invoice.id)", ["action": "set-paid", "paid": true])
        await AppModel.shared.changed()
        return .result(dialog: "Invoice \(invoice.number) is paid.")
    }
}

struct OutstandingIntent: AppIntent {
    static let title: LocalizedStringResource = "Money Outstanding"
    static let description = IntentDescription("Tells you what clients still owe.", categoryName: "Invoices", resultValueName: "Outstanding")
    static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

    func perform() async throws -> some IntentResult & ReturnsValue<IntentCurrencyAmount> & ProvidesDialog {
        let stats = try await IntentSite.load("invoices", as: InvoiceList.self, needing: .invoices).stats
        let amount = IntentCurrencyAmount(amount: Decimal(stats.outstanding) / 100, currencyCode: "GBP")
        guard stats.unpaidCount > 0 else { return .result(value: amount, dialog: "Nothing is outstanding.") }
        let overdue = stats.overdueCount > 0 ? " \(Money.format(stats.overdue)) of it is overdue." : ""
        return .result(
            value: amount,
            dialog: "\(Money.format(stats.outstanding)) is outstanding across \(Format.plural(stats.unpaidCount, "invoice")).\(overdue)")
    }
}

// MARK: - Galleries

struct AddPhotosIntent: AppIntent {
    static let title: LocalizedStringResource = "Add Photos to Album"
    static let description = IntentDescription("Uploads photos and videos to one of your albums.", categoryName: "Galleries")
    @Parameter(title: "Photos", supportedContentTypes: [.image, .movie]) var files: [IntentFile]
    @Parameter(title: "Album") var album: AlbumEntity

    static var parameterSummary: some ParameterSummary { Summary("Add \(\.$files) to \(\.$album)") }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let uploader = Uploader(api: try await IntentSite.api(), albumId: album.id)
        var problems: [String] = []
        for file in files {
            do {
                let prepared = try Self.prepare(file)
                defer { prepared.discard() }
                try await uploader.send(prepared) { _ in }
            } catch {
                problems.append(error.localizedDescription)
            }
        }
        await AppModel.shared.changed()
        if let first = problems.first {
            let sent = files.count - problems.count
            throw IntentProblem("\(Format.number(sent)) of \(Format.plural(files.count, "file")) uploaded. \(first)")
        }
        return .result(dialog: "Added \(Format.plural(files.count, "file")) to \(album.title).")
    }

    private static func prepare(_ file: IntentFile) throws -> UploadFile {
        if let url = file.fileURL {
            let isScoped = url.startAccessingSecurityScopedResource()
            defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
            return try UploadFile.prepare(url, named: file.filename)
        }
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let url = folder.appending(path: (file.filename as NSString).lastPathComponent)
        try file.data.write(to: url)
        return try UploadFile.prepare(url)
    }
}

struct AlbumLinkIntent: AppIntent {
    static let title: LocalizedStringResource = "Get Album Link"
    static let description = IntentDescription("Gives the address of an album, to send to a client.", categoryName: "Galleries", resultValueName: "Link")
    @Parameter(title: "Album") var album: AlbumEntity

    static var parameterSummary: some ParameterSummary { Summary("Get the link to \(\.$album)") }

    func perform() async throws -> some IntentResult & ReturnsValue<URL> {
        guard let link = album.link else { throw APIError.unreadable }
        return .result(value: link)
    }
}

// MARK: - Siri and Spotlight

struct GalleryShortcuts: AppShortcutsProvider {
    static let shortcutTileColor = ShortcutTileColor.teal

    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: NewJobIntent(), phrases: ["New job in \(.applicationName)", "Add a job to \(.applicationName)"], shortTitle: "New Job",
            systemImageName: "briefcase")
        AppShortcut(
            intent: NextJobIntent(), phrases: ["Next job in \(.applicationName)", "What’s my next job in \(.applicationName)"],
            shortTitle: "Next Job", systemImageName: "calendar")
        AppShortcut(
            intent: OpenAlbumIntent(), phrases: ["Open \(\.$target) in \(.applicationName)", "Open an album in \(.applicationName)"],
            shortTitle: "Open Album", systemImageName: "photo.on.rectangle.angled")
        AppShortcut(
            intent: OpenJobIntent(), phrases: ["Open job \(\.$target) in \(.applicationName)"], shortTitle: "Open Job",
            systemImageName: "briefcase")
        AppShortcut(
            intent: NewInvoiceIntent(), phrases: ["New invoice in \(.applicationName)", "Write an invoice in \(.applicationName)"],
            shortTitle: "New Invoice", systemImageName: "doc.text")
        AppShortcut(
            intent: OutstandingIntent(), phrases: ["What am I owed in \(.applicationName)", "Money outstanding in \(.applicationName)"],
            shortTitle: "Outstanding", systemImageName: "sterlingsign.circle")
    }
}

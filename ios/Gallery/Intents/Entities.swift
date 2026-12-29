import AppIntents
import Foundation

/// The site, for an intent: signed in, and with the feature it needs switched on.
enum IntentSite {
    static func api(needing feature: Feature? = nil) async throws -> API {
        guard let account = SiteAccount.load() else { throw IntentProblem("Sign in to your site in Gallery first.") }
        if let feature, let kept = OfflineStore.shared.load("session"), let session = try? API.decode(kept.data) as SiteSession,
            !session.features[feature]
        {
            throw IntentProblem("\(feature.label) is switched off on your site.")
        }
        return API(account: account)
    }

    /// The site's answer, or the last one kept when it can't be reached.
    static func load<Value: Decodable>(_ path: String, as type: Value.Type = Value.self, needing feature: Feature? = nil) async throws -> Value {
        let api = try await api(needing: feature)
        do {
            let data = try await api.data("GET", path)
            let value: Value = try API.decode(data)
            OfflineStore.shared.save(data, for: path)
            return value
        } catch APIError.unreachable {
            guard let kept = OfflineStore.shared.load(path) else { throw APIError.unreachable }
            return try API.decode(kept.data)
        }
    }

    /// Lists for choosing from are quietly empty when there's nothing to choose.
    static func choices<Value: Decodable, Item>(_ path: String, as type: Value.Type, _ items: (Value) -> [Item]) async -> [Item] {
        (try? await load(path, as: type)).map(items) ?? []
    }
}

struct IntentProblem: Error, CustomLocalizedStringResourceConvertible {
    let localizedStringResource: LocalizedStringResource
    init(_ message: String) { localizedStringResource = LocalizedStringResource(stringLiteral: message) }
}

extension APIError: CustomLocalizedStringResourceConvertible {
    var localizedStringResource: LocalizedStringResource { LocalizedStringResource(stringLiteral: errorDescription ?? "Something went wrong.") }
}

// MARK: - Jobs

struct JobEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Job", numericFormat: "\(placeholder: .int) jobs")
    static let defaultQuery = JobQuery()

    var id: Int
    @Property(title: "Name") var title: String
    @Property(title: "Client") var client: String
    @Property(title: "Location") var location: String
    @Property(title: "Starts") var starts: Date?
    @Property(title: "Ends") var ends: Date?
    @Property(title: "Delivered") var delivered: Bool
    var when: String

    init(_ job: Job) {
        id = job.id
        let (day, time) = Format.jobDate(job.startsAt, job.endsAt)
        when = Format.list(day.isEmpty ? "No date" : day, time)
        title = job.name
        client = job.client
        location = job.location
        starts = job.startsAt.flatMap(Self.local)
        ends = job.endsAt.flatMap(Self.local).map { end in
            // An end before the start is the next day.
            if let start = job.startsAt.flatMap(Self.local), end < start { return end.addingTimeInterval(86_400) }
            return end
        }
        delivered = job.delivered
    }

    /// Job times have no time zone: they're the phone's own.
    private static func local(_ value: String) -> Date? {
        let day = value.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard day.count == 3 else { return nil }
        let clock = Format.clock(value).split(separator: ":").compactMap { Int($0) }
        return Calendar.current.date(
            from: DateComponents(year: day[0], month: day[1], day: day[2], hour: clock.first ?? 0, minute: clock.last ?? 0))
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", subtitle: "\(Format.list(when, client))", image: .init(systemName: "briefcase"))
    }
}

struct JobQuery: EntityStringQuery {
    private func all() async -> [Job] { await IntentSite.choices("jobs", as: JobList.self, \.bookings) }

    func entities(for identifiers: [Int]) async throws -> [JobEntity] {
        await all().filter { identifiers.contains($0.id) }.map(JobEntity.init)
    }
    func entities(matching string: String) async throws -> [JobEntity] {
        await all().filter { Format.matches(string, $0.title, $0.client, $0.location) }.map(JobEntity.init)
    }
    func suggestedEntities() async throws -> [JobEntity] {
        await all().filter { $0.upcoming && $0.status != "cancelled" }.sorted { ($0.startsAt ?? "~") < ($1.startsAt ?? "~") }.map(JobEntity.init)
    }
}

// MARK: - Albums

struct AlbumEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Album", numericFormat: "\(placeholder: .int) albums")
    static let defaultQuery = AlbumQuery()

    var id: Int
    @Property(title: "Title") var title: String
    @Property(title: "Link") var link: URL?
    @Property(title: "Photos") var photos: Int
    @Property(title: "Views") var views: Int
    @Property(title: "Public") var isPublic: Bool

    init(_ album: AlbumSummary) {
        id = album.id
        title = album.title
        link = SiteAccount.load().map { API(account: $0).page("/\(album.slug)") }
        photos = album.count ?? 0
        views = album.views
        isPublic = album.isPublic
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", subtitle: "\(Format.plural(photos, "photo"))", image: .init(systemName: "photo.on.rectangle.angled"))
    }
}

struct AlbumQuery: EntityStringQuery {
    private func all() async -> [AlbumSummary] { await IntentSite.choices("albums", as: AlbumList.self, \.albums) }

    func entities(for identifiers: [Int]) async throws -> [AlbumEntity] {
        await all().filter { identifiers.contains($0.id) }.map(AlbumEntity.init)
    }
    func entities(matching string: String) async throws -> [AlbumEntity] {
        await all().filter { Format.matches(string, $0.title) }.map(AlbumEntity.init)
    }
    func suggestedEntities() async throws -> [AlbumEntity] { await all().map(AlbumEntity.init) }
}

// MARK: - Invoices

struct InvoiceEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Invoice", numericFormat: "\(placeholder: .int) invoices")
    static let defaultQuery = InvoiceQuery()

    var id: Int
    @Property(title: "Number") var number: String
    @Property(title: "Client") var client: String
    @Property(title: "Total") var total: IntentCurrencyAmount
    @Property(title: "Status") var status: String

    init(_ invoice: InvoiceSummary) {
        id = invoice.id
        number = Format.invoice(invoice.number)
        client = invoice.billToName
        total = IntentCurrencyAmount(amount: Decimal(invoice.total) / 100, currencyCode: "GBP")
        status = invoice.state.label
    }

    var displayRepresentation: DisplayRepresentation {
        let amount = total.amount.formatted(.currency(code: "GBP").locale(Format.locale))
        return DisplayRepresentation(
            title: "\(client.isEmpty ? number : client)", subtitle: "\(Format.list(amount, status, number))", image: .init(systemName: "sterlingsign.circle"))
    }
}

struct InvoiceQuery: EntityStringQuery {
    private func all() async -> [InvoiceSummary] { await IntentSite.choices("invoices", as: InvoiceList.self, \.invoices) }

    func entities(for identifiers: [Int]) async throws -> [InvoiceEntity] {
        await all().filter { identifiers.contains($0.id) }.map(InvoiceEntity.init)
    }
    func entities(matching string: String) async throws -> [InvoiceEntity] {
        await all().filter { Format.matches(string, $0.billToName, $0.number) }.map(InvoiceEntity.init)
    }
    func suggestedEntities() async throws -> [InvoiceEntity] {
        await all().filter { $0.state != .paid }.map(InvoiceEntity.init)
    }
}

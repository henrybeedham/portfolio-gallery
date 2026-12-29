import Foundation

/// Keeps the jobs and invoices that matter now on the phone before they've been opened, so they can
/// be read at a venue with no signal. Anything else is kept once it's been looked at.
enum OfflineCopies {
    private static let lastKey = "offline-copies"
    private static let limit = 40

    static func refresh(_ app: AppModel) async {
        guard let api = await app.api, await app.session != nil else { return }
        let last = AppGroup.defaults.object(forKey: lastKey) as? Date ?? .distantPast
        guard Date.now.timeIntervalSince(last) > 30 * 60 else { return }
        AppGroup.defaults.set(Date.now, forKey: lastKey)

        var paths = ["dashboard", "albums"]
        if await app.has(.jobs), let list = await keep("jobs", api, as: JobList.self) {
            let money = await app.has(.invoices)
            let current = list.bookings.filter { job in job.stage(invoices: money).map { $0 != .done } ?? false }
                .sorted { ($0.startsAt ?? "~") < ($1.startsAt ?? "~") }
            paths += current.prefix(limit).map { "jobs/\($0.id)" }
        }
        if await app.has(.invoices), let list = await keep("invoices", api, as: InvoiceList.self) {
            paths += list.invoices.filter { $0.state != .paid }.prefix(limit).map { "invoices/\($0.id)" }
        }
        for path in paths {
            // Signed out, or the connection went: leave the rest for next time.
            guard await app.account == api.account else { return OfflineStore.shared.clear() }
            guard let data = try? await api.data("GET", path) else { return AppGroup.defaults.removeObject(forKey: lastKey) }
            OfflineStore.shared.save(data, for: path)
        }
    }

    static func forget() { AppGroup.defaults.removeObject(forKey: lastKey) }

    private static func keep<Value: Decodable>(_ path: String, _ api: API, as type: Value.Type) async -> Value? {
        guard let data = try? await api.data("GET", path) else { return nil }
        OfflineStore.shared.save(data, for: path)
        return try? API.decode(data)
    }
}

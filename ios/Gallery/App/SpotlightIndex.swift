import CoreSpotlight
import UniformTypeIdentifiers

/// Galleries, jobs and invoices, found from the Home Screen's own search. Each one's identifier is
/// the app address the Router opens.
enum SpotlightIndex {
    private static let domain = "site"

    static func clear() {
        CSSearchableIndex.default().deleteAllSearchableItems { _ in }
    }

    static func refresh(_ app: AppModel) async {
        guard CSSearchableIndex.isIndexingAvailable(), let api = await app.api else { return }
        guard let entries = try? await api.get("search", as: [SearchEntry].self) else { return }
        let items = entries.filter { $0.kind != "client" }.compactMap(item)
        let index = CSSearchableIndex.default()
        try? await index.deleteSearchableItems(withDomainIdentifiers: [domain])
        // Signed out while the site was answering.
        guard await app.account != nil else { return }
        try? await index.indexSearchableItems(items)
    }

    private static func item(_ entry: SearchEntry) -> CSSearchableItem? {
        guard entry.href.hasPrefix("/admin/") else { return nil }
        let details = CSSearchableItemAttributeSet(contentType: .content)
        details.title = entry.title
        details.contentDescription = entry.detail
        details.keywords = entry.keywords.split(separator: " ").map(String.init)
        return CSSearchableItem(
            uniqueIdentifier: "portfolio-gallery://" + entry.href.dropFirst("/admin/".count), domainIdentifier: domain, attributeSet: details)
    }
}

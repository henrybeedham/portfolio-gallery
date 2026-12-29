import Foundation
import Testing

@testable import Gallery

/// Every page's answer from the site can be read. The fixtures are real ones.
struct ReadingTests {
    @Test func pages() throws {
        _ = try load("session", as: SiteSession.self)
        _ = try load("dashboard", as: Dashboard.self)
        _ = try load("search", as: [SearchEntry].self)
        _ = try load("albums", as: AlbumList.self)
        _ = try load("albums_1", as: AlbumDetail.self)
        _ = try load("albums_new_job_1", as: NewAlbum.self)
        _ = try load("jobs", as: JobList.self)
        _ = try load("jobs_3", as: JobDetail.self)
        _ = try load("jobs_new", as: NewJob.self)
        _ = try load("enquiries", as: EnquiryList.self)
        _ = try load("invoices", as: InvoiceList.self)
        _ = try load("invoices_1", as: InvoiceDetail.self)
        _ = try load("invoices_new_job_1", as: InvoiceEditorData.self)
        _ = try load("invoices_settings", as: InvoicingSettings.self)
        _ = try load("invoices_tax_year", as: TaxYear.self)
        _ = try load("analytics_period_all", as: AnalyticsData.self)
        _ = try load("summary", as: WidgetSummary.self)
    }

    @Test func settings() throws {
        _ = try load("settings", as: SettingsData.self)
        _ = try load("appearance", as: AppearanceData.self)
        _ = try load("themes_harbour", as: ThemeEditorData.self)
        _ = try load("storage", as: StorageData.self)
        _ = try load("backups", as: BackupsData.self)
        _ = try load("errors", as: ErrorsData.self)
        _ = try load("devices", as: DeviceList.self)
        _ = try load("lightroom", as: LightroomData.self)
        _ = try load("mcp", as: MCPData.self)
        _ = try load("widgets", as: WidgetsData.self)
    }

    @Test func publicPages() throws {
        let home = try load("home", as: Homepage.self)
        #expect(home.featured?.slug == "coastal-light")
        #expect(!home.settings.siteTitle.isEmpty)
        let open = try load("galleries_coastal_light", as: Gallery.self)
        #expect(open.status == "ok" && open.photos?.isEmpty == false)
        let locked = try load("galleries_harbour_wedding_preview", as: Gallery.self)
        #expect(locked.status == "locked" && locked.photos == nil)
    }
}

import Foundation
import Testing
import UIKit

@testable import Gallery

struct AddressTests {
    @Test(arguments: [
        ("photos.example.com", ["https://photos.example.com"]),
        ("  https://photos.example.com/admin?x=1 ", ["https://photos.example.com"]),
        ("http://photos.example.com", ["https://photos.example.com"]),
        ("localhost:3000", ["http://localhost:3000", "https://localhost:3000"]),
        ("192.168.1.20:3000", ["http://192.168.1.20:3000", "https://192.168.1.20:3000"]),
        ("http://nas.local", ["http://nas.local"]),
        ("172.32.0.1", ["https://172.32.0.1"]),
    ])
    func whereToLook(typed: String, tried: [String]) throws {
        #expect(try SignIn.addresses(typed).map(\.absoluteString) == tried)
    }

    @Test(arguments: ["", "not a site", "https://"]) func nonsense(typed: String) {
        #expect(throws: SignIn.Problem.self) { try SignIn.addresses(typed) }
    }
}

struct TokenTests {
    private let site = URL(string: "https://photos.example.com")!

    private func request(_ url: String) -> URLRequest {
        var request = URLRequest(url: URL(string: url)!)
        request.setValue("Bearer secret", forHTTPHeaderField: "Authorization")
        return request
    }

    @Test func redirectsToAnotherHostLoseIt() {
        let from = request("https://photos.example.com/media/a/thumb")
        for away in ["https://bucket.example.net/a", "http://photos.example.com/a", "https://photos.example.com:8443/a"] {
            #expect(KeepTokenHome.redirected(from: from, to: request(away)).value(forHTTPHeaderField: "Authorization") == nil)
        }
        #expect(
            KeepTokenHome.redirected(from: from, to: URLRequest(url: site.appending(path: "b"))).value(forHTTPHeaderField: "Authorization")
                == "Bearer secret")
    }

    @Test func signedPhotoAddressesDoNotGetIt() {
        let api = API(account: SiteAccount(url: site, title: "", token: "secret"))
        let signed = ImageRef(key: "a", v: 1, w: 1, h: 1, src: ["thumb": "https://bucket.example.net/a?sig=1"])
        #expect(api.media(signed, .thumb).value(forHTTPHeaderField: "Authorization") == nil)
        let own = ImageRef(key: "a", v: 2, w: 1, h: 1, src: nil)
        #expect(api.media(own, .thumb).value(forHTTPHeaderField: "Authorization") == "Bearer secret")
        #expect(api.media(own, .thumb).url?.absoluteString == "https://photos.example.com/media/a/thumb?v=2")
    }
}

struct OfflineTests {
    @Test func whatIsKept() {
        for path in ["jobs", "jobs/3", "invoices/1", "albums/2", "galleries/coastal-light?tag=1", "summary"] { #expect(OfflineStore.keeps(path)) }
        for path in ["settings", "storage", "jobs/new", "invoices/new?job=1", "invoices/1/pdf", "invoices/settings", "backups", "mcp"] {
            #expect(!OfflineStore.keeps(path))
        }
    }

    @Test func savedAndCleared() throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let store = OfflineStore(folder: folder)
        store.save(Data("[]".utf8), for: "jobs")
        store.save(Data("[]".utf8), for: "settings")
        #expect(store.load("jobs")?.data == Data("[]".utf8))
        #expect(store.load("settings") == nil)
        store.clear()
        #expect(store.load("jobs") == nil)
    }
}

struct ClashTests {
    private func job(_ id: Int, _ start: String, _ end: String? = nil, _ status: String = "confirmed") -> ClashJob {
        ClashJob(id: id, title: "\(id)", startsAt: start, endsAt: end, status: status)
    }

    @Test func overlapsComeFirst() {
        let others = [
            job(1, "2026-12-08"), job(2, "2026-12-08T22:00", "2026-12-08T23:30"), job(3, "2026-12-08T09:00", "2026-12-08T10:00"),
            job(4, "2026-12-09T18:00"), job(5, "2026-12-08T18:00", nil, "cancelled"), job(6, "2026-12-08T19:00"),
        ]
        let found = Clash.find(id: 6, startsAt: "2026-12-08T18:00", endsAt: "2026-12-08T01:00", status: "confirmed", among: others)
        #expect(found.map(\.job.id) == [2, 1, 3])
        #expect(found.map(\.overlap) == [true, false, false])
    }

    @Test func cancelledJobsNeverClash() {
        #expect(Clash.find(id: nil, startsAt: "2026-12-08", endsAt: nil, status: "cancelled", among: [job(1, "2026-12-08")]).isEmpty)
    }
}

struct RichTextTests {
    @Test func descriptions() {
        #expect(
            RichText.markdown("<p>A <strong>bold</strong> <a href=\"https://example.com\">link</a> &amp; more</p>\n<ul>\n<li>One</li>\n<li>Two</li>\n</ul>")
                == "A **bold** [link](https://example.com) & more\n\n• One\n• Two")
    }

    @Test func punctuationIsLeftAlone() {
        #expect(String(RichText.text("<p>2 * 3 * 4 and snake_case_name [sic]</p>").characters) == "2 * 3 * 4 and snake_case_name [sic]")
        #expect(String(RichText.text("<p>&lt;b&gt;</p>").characters) == "<b>")
    }
}

@MainActor struct RouterTests {
    private func opened(_ address: String) -> Router {
        let router = Router()
        router.open(URL(string: address)!)
        return router
    }

    @Test func theSitesAddressesAndTheApps() {
        for address in ["portfolio-gallery://jobs/3", "https://photos.example.com/admin/jobs/3"] {
            let router = opened(address)
            #expect(router.section == .jobs)
            #expect(router.path(for: .jobs).wrappedValue == [.job(3)])
        }
        #expect(opened("portfolio-gallery://invoices/new?job=4").editor == .newInvoice(job: 4, from: nil))
        #expect(opened("https://photos.example.com/admin/invoices/tax-year").path(for: .invoices).wrappedValue == [.taxYear])
        #expect(opened("https://photos.example.com/admin/jobs?show=deliver").filters[.jobs] == "deliver")
        #expect(!Router().open(URL(string: "https://photos.example.com/coastal-light")!))
    }

    @Test func tabsFollowTheFeatures() {
        #expect(Router.tabs { _ in true } == [.dashboard, .albums, .jobs, .invoices, .more])
        #expect(Router.tabs { $0 != .jobs } == [.dashboard, .albums, .invoices, .enquiries, .more])
        #expect(Router.tabs { _ in false } == [.dashboard, .albums, .more])
    }

    @Test func aSectionUnderMoreHasItsPlaceKept() {
        let router = Router()
        let tabs = Router.tabs { _ in true }
        router.open(.settings(.backups))
        #expect(router.tab(in: tabs) == .more)
        #expect(router.path(for: .more, in: tabs).wrappedValue == [.section(.settings), .settings(.backups)])
        router.choose(tab: .jobs, in: tabs)
        router.choose(tab: .more, in: tabs)
        #expect(router.section == .settings)
    }
}

@MainActor struct InvoiceEditorTests {
    @Test func startsUnchangedAndAddsUp() throws {
        let data = try load("invoices_new_job_1", as: InvoiceEditorData.self)
        let editor = InvoiceEditor(data: data, isNew: true)
        #expect(!editor.hasChanges)
        editor.addItem()
        #expect(editor.hasChanges)
        #expect(editor.items.count == data.initial.items.count + 1)
        editor.remove(editor.items.last!.id)
        #expect(!editor.hasChanges)
    }
}

struct PhotoWallTests {
    @Test func masonryKeepsEveryPhotoInOrder() throws {
        let photos = try #require(try load("galleries_coastal_light", as: Gallery.self).photos)
        let columns = PhotoWall.columns(photos, 2)
        #expect(columns.flatMap(\.self).map(\.id).sorted() == photos.map(\.id).sorted())
        #expect(columns[0].first == photos[0] && columns[1].first == photos[1])
    }
}

struct IntentTests {
    @Test func datesAndTimes() {
        #expect(NewJobIntent.day(DateComponents(year: 2026, month: 12, day: 8)) == "2026-12-08")
        #expect(NewJobIntent.day(nil) == "")
        #expect(NewJobIntent.clock(DateComponents(hour: 18, minute: 5)) == "18:05")
        #expect(NewJobIntent.clock(DateComponents()) == "")
    }
}

struct UploadTests {
    @Test func formsKeepTheirFieldsApart() {
        var form = MultipartForm()
        form.add("title", "Emma & James")
        form.add("file", file: Data("x".utf8), named: "a\"\r\nb.jpg")
        let text = String(decoding: form.data, as: UTF8.self)
        #expect(text.contains("name=\"title\"\r\n\r\nEmma & James\r\n"))
        #expect(text.contains("filename=\"ab.jpg\""))
    }

    @Test func otherKindsOfPhotoBecomeJPEGs() throws {
        let source = URL.temporaryDirectory.appending(path: "photo-\(UUID().uuidString).tiff")
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 10)).image { $0.fill(CGRect(x: 0, y: 0, width: 20, height: 10)) }
        let output = CGImageDestinationCreateWithURL(source as CFURL, "public.tiff" as CFString, 1, nil)!
        CGImageDestinationAddImage(output, image.cgImage!, [kCGImagePropertyExifDictionary: [kCGImagePropertyExifUserComment: "kept"]] as CFDictionary)
        #expect(CGImageDestinationFinalize(output))
        let file = try UploadFile.prepare(source, named: "Beach.tiff")
        defer { file.discard() }
        #expect(file.name == "Beach.jpg" && file.mime == "image/jpeg" && file.size > 0)
        let made = try #require(CGImageSourceCreateWithURL(file.url as CFURL, nil))
        let properties = CGImageSourceCopyPropertiesAtIndex(made, 0, nil) as? [CFString: Any]
        #expect((properties?[kCGImagePropertyExifDictionary] as? [CFString: Any])?[kCGImagePropertyExifUserComment] as? String == "kept")
        #expect(throws: (any Error).self) { try UploadFile.prepare(URL(filePath: "/etc/hosts")) }
    }
}

import AppIntents
import Foundation
import Testing
import UIKit

@testable import Gallery

/// What Shortcuts and Siri do, against a running site. Skipped unless TEST_RUNNER_GALLERY_SITE and
/// TEST_RUNNER_GALLERY_TOKEN are set (see ios/README.md).
@Suite(.serialized, .enabled(if: ProcessInfo.processInfo.environment["GALLERY_TOKEN"] != nil))
struct LiveIntentTests {
    @Test func aJobIsAddedFoundAndDelivered() async throws {
        let name = "Siri Job \(Int.random(in: 1000...9999))"
        let new = NewJobIntent()
        new.name = name
        new.date = Calendar.current.dateComponents([.year, .month, .day], from: .now)
        new.start = DateComponents(hour: 9, minute: 30)
        new.end = DateComponents(hour: 11, minute: 0)
        new.location = "Studio"
        new.isTentative = false
        let made = try #require(try await new.perform().value)
        #expect(made.title == name && made.location == "Studio")
        #expect(made.starts.map { Calendar.current.component(.hour, from: $0) } == 9)

        let found = try await JobQuery().entities(matching: name)
        #expect(found.map(\.id) == [made.id])
        let next = try await NextJobIntent().perform().value
        #expect(next != nil)

        let deliver = MarkDeliveredIntent()
        deliver.job = made
        deliver.isDelivered = true
        _ = try await deliver.perform()
        #expect(try await JobQuery().entities(for: [made.id]).first?.delivered == true)

        try await IntentSite.api().delete("jobs/\(made.id)")
    }

    @Test func photosGoIntoAnAlbum() async throws {
        let album = try #require(try await AlbumQuery().suggestedEntities().first)
        let image = UIGraphicsImageRenderer(size: CGSize(width: 60, height: 40)).image { context in
            UIColor.systemTeal.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 60, height: 40))
        }
        let add = AddPhotosIntent()
        add.files = [IntentFile(data: try #require(image.jpegData(compressionQuality: 0.9)), filename: "shortcut.jpg")]
        add.album = album
        _ = try await add.perform()
        #expect(try await AlbumQuery().entities(for: [album.id]).first?.photos == album.photos + 1)

        let link = AlbumLinkIntent()
        link.album = album
        #expect(try await link.perform().value?.host() == SiteAccount.load()?.url.host())
    }

    @Test func whatIsOwed() async throws {
        let owed = try await OutstandingIntent().perform().value
        #expect(owed?.currencyCode == "GBP")
    }
}

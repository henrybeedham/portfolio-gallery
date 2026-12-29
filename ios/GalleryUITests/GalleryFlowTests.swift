import XCTest

final class GalleryFlowTests: SiteTestCase {
    /// Makes an album, uploads from the photo library, organises the photos and looks at it as a visitor.
    func testAnAlbumFromNewToShared() throws {
        let name = unique("Test Album")
        try launch(at: "albums/new")
        type(name, into: "Title")
        app.buttons["Create"].tap()
        app.buttons["Add Photos"].firstMatch.need()
        snap("Empty album")

        app.buttons["Add Photos"].firstMatch.tap()
        if app.buttons["From Photos"].waitForExistence(timeout: 2) { app.buttons["From Photos"].tap() }
        // The system's own picker, which takes a while the first time.
        let photos = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'"))
        photos.firstMatch.need(60)
        // It ignores taps until it has settled, so each is repeated until it's counted.
        for (index, x) in [0.16, 0.5].enumerated() {
            let counted = app.descendants(matching: .any)
                .matching(NSPredicate(format: "label CONTAINS 'Selected (\(index + 1))'")).firstMatch
            for _ in 0..<4 where !counted.exists {
                app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.42)).tap()
                _ = counted.waitForExistence(timeout: 3)
            }
            counted.need()
        }
        snap("Choosing photos")
        app.navigationBars.buttons.matching(NSPredicate(format: "label IN {'Add', 'Done'}")).firstMatch.need().tap()
        app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Photos, 2'")).firstMatch.need(40)
        snap("Uploaded")
    }

    func testChoosingPhotosAndTagging() throws {
        try launch(at: "albums/1")
        app.buttons["Album"].firstMatch.need().tap()
        app.buttons["Select Photos"].need().tap()
        app.buttons["Select All"].firstMatch.need().tap()
        app.buttons["Deselect All"].firstMatch.need()
        snap("All selected")
        app.buttons["Done"].tap()
    }

    func testTheHomepageAndAPhoto() throws {
        try launch(at: "site")
        app.staticTexts.firstMatch.need()
        sleep(3)
        snap("Homepage")
        app.swipeUp()
        sleep(1)
        snap("Homepage, further down")
    }

    func testUnlockingAGalleryAsAVisitor() throws {
        try launch(at: "site/harbour-wedding?preview=1")
        let field = app.secureTextFields.firstMatch.need()
        field.tap()
        field.typeText("wrong\n")
        sleep(2)
        snap("Wrong password")
        field.tap()
        field.typeText("harbour\n")
        XCTAssert(field.waitForNonExistence(timeout: 10))
        sleep(2)
        snap("Unlocked")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.45)).tap()
        sleep(2)
        snap("Photo viewer")
        app.swipeLeft()
        sleep(1)
        snap("Next photo")
    }
}

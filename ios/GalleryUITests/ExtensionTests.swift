import XCTest

/// Outside the app: its widgets on the Home Screen, and the share sheet in Photos. They read
/// the account from the Keychain, so these sign in for real first.
final class ExtensionTests: SiteTestCase {
    private func beSignedIn() throws {
        _ = try need("PASSWORD")
        app.launch()
        if !app.tabBars.buttons["More"].waitForExistence(timeout: 4) { try signIn() }
        sleep(2)
    }

    func testSharingFromPhotos() throws {
        try beSignedIn()
        let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
        photos.launch()
        for title in ["Continue", "Not Now"] where photos.buttons[title].waitForExistence(timeout: 3) { photos.buttons[title].tap() }
        photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'")).firstMatch.need(30)
        photos.coordinate(withNormalizedOffset: CGVector(dx: 0.16, dy: 0.24)).tap()
        sleep(2)
        snap("A photo in Photos")
        photos.buttons["Share"].firstMatch.need().tap()
        sleep(3)
        snap("Share sheet")
        let gallery = photos.cells.matching(NSPredicate(format: "label CONTAINS 'Gallery'")).firstMatch
        gallery.need(10).tap()
        sleep(4)
        snap("Choosing an album")
        photos.buttons["Add"].firstMatch.need().tap()
        photos.buttons["Done"].firstMatch.need(40)
        snap("Shared")
        photos.buttons["Done"].firstMatch.tap()
    }

    func testWidgets() throws {
        try beSignedIn()
        XCUIDevice.shared.press(.home)
        XCUIDevice.shared.press(.home)
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2)
        springboard.buttons["Edit"].need().tap()
        springboard.buttons["Add Widget"].need().tap()
        let search = springboard.searchFields.firstMatch.need()
        search.tap()
        search.typeText("Gallery")
        sleep(2)
        snap("Widget search")
        springboard.collectionViews.cells.containing(NSPredicate(format: "label CONTAINS 'Gallery'")).firstMatch.need().tap()
        sleep(3)
        for page in 0..<14 {
            snap("Widget \(page)")
            springboard.swipeLeft()
            sleep(1)
        }
        springboard.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch.need().tap()
        sleep(6)
        snap("On the Home Screen")
        XCUIDevice.shared.press(.home)
    }
}

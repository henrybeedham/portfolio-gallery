import XCTest

/// Drives the app against a running site. Set these when running `xcodebuild test` (see
/// ios/README.md); without them the tests are skipped:
///
///     TEST_RUNNER_GALLERY_SITE      its address
///     TEST_RUNNER_GALLERY_TOKEN     an app token, for everything but signing in
///     TEST_RUNNER_GALLERY_PASSWORD  the admin password, for signing in
///
/// Use a site made for the purpose: the tests add jobs, invoices and albums to it.
@MainActor
class SiteTestCase: XCTestCase {
    let app = XCUIApplication()
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    static func setting(_ name: String) -> String? { ProcessInfo.processInfo.environment["GALLERY_\(name)"] }

    func need(_ name: String) throws -> String {
        guard let value = Self.setting(name) else { throw XCTSkip("Set TEST_RUNNER_GALLERY_\(name) to run this.") }
        return value
    }

    override func setUp() async throws { continueAfterFailure = false }

    /// Starts the app signed in, at one of its own addresses.
    func launch(at page: String = "dashboard") throws {
        app.launchEnvironment = [
            "GALLERY_SITE": try need("SITE"), "GALLERY_TOKEN": try need("TOKEN"), "GALLERY_OPEN": "portfolio-gallery://\(page)",
        ]
        app.launch()
    }

    /// Fills in the site's own sign-in page, if it's showing.
    func signInOnTheSite(_ page: XCUIElement) throws {
        let password = try need("PASSWORD")
        let user = page.textFields.firstMatch
        if user.waitForExistence(timeout: 8) {
            user.tap()
            user.typeText("admin\t")
            let secret = page.secureTextFields.firstMatch.need()
            secret.tap()
            sleep(1)
            app.typeText(password + "\n")
        }
    }

    /// Signs in from the connect screen, on the site's own page.
    func signIn() throws {
        let site = try need("SITE")
        let address = app.textFields["Site address"].need()
        address.tap()
        if app.buttons["Clear"].exists { app.buttons["Clear"].tap() }
        address.typeText(site)
        app.buttons["Continue"].firstMatch.tap()

        // iOS asks before showing the site.
        let ask = springboard.buttons["Continue"]
        if ask.waitForExistence(timeout: 10) { ask.tap() }

        let page = app.webViews.firstMatch.need(20)
        try signInOnTheSite(page)
        snap("Allowing the app")
        page.buttons.matching(NSPredicate(format: "label ==[c] 'Allow'")).firstMatch.need(15).tap()

        let later = springboard.buttons["Not Now"]
        if later.waitForExistence(timeout: 3) { later.tap() }
        app.tabBars.buttons["Home"].need(20)
    }

    func signOut() {
        app.tabBars.buttons["More"].tap()
        if !app.buttons["Settings"].waitForExistence(timeout: 2) { app.tabBars.buttons["More"].tap() }
        app.swipeUp()
        app.buttons["Settings"].firstMatch.need().tap()
        for _ in 0..<4 where !app.buttons["Sign Out"].exists { app.swipeUp() }
        app.buttons["Sign Out"].need().tap()
        app.alerts.buttons["Sign Out"].need().tap()
    }

    /// Something unlikely to be there already.
    func unique(_ name: String) -> String { "\(name) \(Int.random(in: 1000...9999))" }

    func snap(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func type(_ text: String, into field: String) {
        let element = app.descendants(matching: .any).matching(
            NSPredicate(format: "(elementType == %d OR elementType == %d) AND label BEGINSWITH %@",
                XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.textView.rawValue, field)
        ).firstMatch
        element.need().tap()
        element.typeText(text)
    }
}

extension XCUIElement {
    /// Waits for the element, failing the test if it never comes.
    @discardableResult
    func need(_ seconds: TimeInterval = 10, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        XCTAssert(waitForExistence(timeout: seconds), "\(self) isn’t there", file: file, line: line)
        return self
    }
}

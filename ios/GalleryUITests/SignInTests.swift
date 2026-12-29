import XCTest

final class SignInTests: SiteTestCase {
    /// The whole way in: the site's address, its own sign-in page, allowing the app, and out again.
    func testSigningInOnTheSite() throws {
        _ = try need("PASSWORD")
        app.launch()
        // Signed in from an earlier run.
        if app.tabBars.buttons["More"].waitForExistence(timeout: 4) { signOut() }

        try signIn()
        snap("Signed in")

        // Kept in the Keychain, so it's still signed in next time.
        app.terminate()
        app.launch()
        app.tabBars.buttons["Home"].need()
        signOut()
        app.textFields["Site address"].need()
    }

    func testAnAddressThatIsNotASite() throws {
        _ = try need("SITE")
        app.launch()
        guard app.textFields["Site address"].waitForExistence(timeout: 4) else { throw XCTSkip("Signed in.") }
        app.textFields["Site address"].tap()
        if app.buttons["Clear"].exists { app.buttons["Clear"].tap() }
        app.textFields["Site address"].typeText("localhost:9\n")
        app.staticTexts["Couldn’t reach the site. Check your connection and try again."].need(20)
    }
}

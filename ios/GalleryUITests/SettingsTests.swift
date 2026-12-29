import XCTest

final class SettingsTests: SiteTestCase {
    func testChangingTheContactDetails() throws {
        try launch(at: "settings/contact")
        XCTAssertFalse(app.buttons["Save"].need().isEnabled)
        let toggle = app.switches["Show on the Homepage"].need()
        let before = toggle.value as? String
        toggle.switches.firstMatch.tap()
        app.buttons["Save"].tap()
        XCTAssert(app.buttons["Save"].wait(for: \.isEnabled, toEqual: false, timeout: 10))
        try launch(at: "settings/contact")
        XCTAssertNotEqual(app.switches["Show on the Homepage"].need().value as? String, before)
        app.switches["Show on the Homepage"].switches.firstMatch.tap()
        app.buttons["Save"].tap()
        XCTAssert(app.buttons["Save"].wait(for: \.isEnabled, toEqual: false, timeout: 10))
    }

    func testMakingATheme() throws {
        let name = unique("Slate")
        try launch(at: "settings/appearance")
        app.buttons["Create Theme"].firstMatch.need()
        for _ in 0..<3 where !app.buttons["Create Theme"].firstMatch.isHittable { app.swipeUp(velocity: .slow) }
        app.buttons["Create Theme"].firstMatch.tap()
        sleep(3)
        snap("Theme editor")
        let field = app.textFields["Name"].need()
        field.tap()
        field.typeText(name)
        app.swipeUp()
        sleep(1)
        snap("Theme editor, further down")
        app.buttons["Save"].firstMatch.need().tap()
        app.staticTexts[name].firstMatch.need()
        snap("Themes")
    }

    func testMakingABackup() throws {
        try launch(at: "settings/backups")
        app.buttons["Back Up Now"].firstMatch.need().tap()
        sleep(3)
        snap("Backups")
    }

    func testTurningAFeatureOffAndOn() throws {
        try launch(at: "settings/features")
        app.switches["Jobs"].need().switches.firstMatch.tap()
        app.buttons["Save"].tap()
        XCTAssert(app.tabBars.buttons["Jobs"].waitForNonExistence(timeout: 10))
        snap("Without jobs")
        try launch(at: "settings/features")
        app.switches["Jobs"].need().switches.firstMatch.tap()
        app.buttons["Save"].tap()
        app.tabBars.buttons["Jobs"].need()
    }

    /// Saving one needs Face ID set up in the simulator (Features → Face ID → Enrolled) and a matching
    /// face while this runs; without, it goes as far as iOS asking.
    func testAddingAPasskey() throws {
        _ = try need("PASSWORD")
        try launch(at: "settings/signIn")
        app.buttons["Add Passkey"].firstMatch.need().tap()
        let ask = springboard.buttons["Continue"]
        if ask.waitForExistence(timeout: 10) { ask.tap() }
        let page = app.webViews.firstMatch.need(20)
        try signInOnTheSite(page)
        page.buttons.matching(NSPredicate(format: "label ==[c] 'Add Passkey'")).firstMatch.need(15).tap()
        sleep(4)
        snap("Adding a passkey")
        // iOS's own prompt, which has More Options below its button; the site's page has an Add Passkey too.
        let prompts = [springboard, XCUIApplication(bundleIdentifier: "com.apple.AuthenticationServicesUI"), app]
        guard let prompt = prompts.first(where: { $0.buttons["More Options"].exists }) else {
            throw XCTSkip("Face ID isn’t set up in this simulator.")
        }
        let agree = prompt.buttons.matching(identifier: "Add Passkey").allElementsBoundByIndex.last { $0.isHittable }
        try XCTUnwrap(agree).tap()
        XCTAssert(app.webViews.firstMatch.waitForNonExistence(timeout: 25))
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'never used'")).firstMatch.need()
        snap("Passkey added")
    }
}

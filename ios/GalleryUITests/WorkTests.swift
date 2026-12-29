import XCTest

final class WorkTests: SiteTestCase {
    func testAJobFromBookingToPaid() throws {
        let name = unique("Harvest Supper")
        try launch(at: "jobs")
        app.buttons["New Job"].firstMatch.need().tap()
        XCTAssertFalse(app.buttons["Save"].need().isEnabled)
        type(name, into: "Name")
        app.buttons["Add Date"].firstMatch.tap()
        type("Northwind", into: "Client")
        app.buttons["Save"].tap()

        app.staticTexts[name].firstMatch.need()
        snap("New job")
        let invoice = app.buttons["New Invoice"].firstMatch
        for _ in 0..<3 where !invoice.isHittable { app.swipeUp() }
        invoice.tap()
        app.buttons["Create"].need().tap()

        app.buttons["Mark as Paid"].firstMatch.need().tap()
        snap("Marking as paid")
        if app.buttons["Save"].waitForExistence(timeout: 3) { app.buttons["Save"].tap() }
        app.staticTexts["Paid"].firstMatch.need()
        snap("Paid invoice")
    }

    func testLeavingUnsavedChangesAsksFirst() throws {
        try launch(at: "jobs/new")
        type("Half finished", into: "Name")
        app.buttons["Cancel"].tap()
        app.alerts.buttons["Discard"].firstMatch.need().tap()
        XCTAssert(app.buttons["Cancel"].waitForNonExistence(timeout: 5))
    }

    func testSearchOpensAJob() throws {
        try launch(at: "search")
        let field = app.searchFields.firstMatch.need()
        field.tap()
        field.typeText("wedding")
        snap("Search")
        app.buttons.matching(NSPredicate(format: "label CONTAINS 'Harbour Wedding' AND label CONTAINS 'photos'")).firstMatch.need().tap()
        XCTAssert(field.waitForNonExistence(timeout: 5))
        snap("Opened from search")
    }

    func testEnquiries() throws {
        try launch(at: "enquiries")
        app.cells.firstMatch.need()
        snap("Enquiries")
    }
}

import Foundation

/// Amounts are whole pence, as on the site (`src/lib/money.ts`).
enum Money {
    static func format(_ pence: Int) -> String {
        (Decimal(pence) / 100).formatted(.currency(code: "GBP").locale(Locale(identifier: "en_GB")))
    }

    /// Whole pounds, for charts and big figures; pence only matter on invoices.
    static func pounds(_ pence: Int) -> String {
        let whole = Int((Double(pence) / 100).rounded())
        return (whole < 0 ? "−£" : "£") + Format.number(abs(whole))
    }

    /// “£1,250.50”, “1250.5” or “60” as pence, or nil if it isn't a number.
    static func parse(_ text: String) -> Int? {
        let cleaned = text.filter { !"£, ".contains($0) }
        guard cleaned.wholeMatch(of: /-?\d*\.?\d+/) != nil, let value = Double(cleaned) else { return nil }
        return Int((value * 100).rounded())
    }

    /// Pence as “60.00”, for a field.
    static func input(_ pence: Int) -> String {
        String(format: "%.2f", locale: Locale(identifier: "en_US_POSIX"), Double(pence) / 100)
    }

    static func line(quantity: Double, rate: Int) -> Int { Int((quantity * Double(rate)).rounded()) }

    static func subtotal(_ items: [InvoiceItem]) -> Int {
        items.reduce(0) { $0 + line(quantity: $1.quantity, rate: $1.rate) }
    }

    static func discount(_ subtotal: Int, _ discount: InvoiceDiscount?) -> Int {
        guard let discount, subtotal > 0 else { return 0 }
        let amount = discount.kind == .percent ? Double(subtotal) * discount.value / 100 : discount.value
        return min(max(Int(amount.rounded()), 0), subtotal)
    }

    static func total(_ items: [InvoiceItem], _ off: InvoiceDiscount?) -> Int {
        let sum = subtotal(items)
        return sum - discount(sum, off)
    }

    /// 2.5 → “2.5”, 4 → “4”.
    static func quantity(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...3)).grouping(.never).locale(Locale(identifier: "en_GB")))
    }
}

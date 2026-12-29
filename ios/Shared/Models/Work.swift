import Foundation

struct JobRef: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
}

/// A photography job. The site's code calls these bookings.
struct Job: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
    var client: String
    var billingAddressId: Int?
    var billingLabel: String?
    var location: String
    var startsAt: String?
    var endsAt: String?
    var status: String
    var delivered: Bool
    var notes: String
    var total: Int
    var invoices: [InvoiceRef]
    var albums: [AlbumRef]
    var payment: String
    var upcoming: Bool

    var name: String { title.isEmpty ? "Untitled job" : title }
}

struct InvoiceRef: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var number: String
    var total: Int
    var share: Int
    var sharedWith: [JobRef]
    var paidAt: String?
    var paidAmount: Int
    var dueDate: String?
    var state: InvoiceState
    var imported: Bool
}

struct AlbumRef: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
    var slug: String
}

enum InvoiceState: String, Codable, Sendable {
    case draft, paid, unpaid, overdue
    case partPaid = "part-paid"

    var label: String {
        switch self {
        case .draft: "Draft"
        case .paid: "Paid"
        case .unpaid: "Unpaid"
        case .overdue: "Overdue"
        case .partPaid: "Part paid"
        }
    }
}

struct JobList: Codable, Sendable {
    var bookings: [Job]
    var stats: Stats
    struct Stats: Codable, Sendable {
        var upcoming: Int
        var toDeliver: Int
        var toInvoice: Int
        var outstanding: Int
        var paid: Int
    }
}

struct JobForm: Codable, Hashable, Sendable {
    var title: String
    var client: String
    var billingAddressId: Int?
    var location: String
    var date: String
    var time: String
    var endTime: String
    var status: String
    var delivered: Bool
    var notes: String

    var body: JSONValue {
        [
            "title": .string(title), "client": .string(client), "billing_address_id": .optional(billingAddressId),
            "location": .string(location), "date": .string(date), "time": .string(time), "end_time": .string(endTime),
            "status": .string(status), "delivered": .bool(delivered), "notes": .string(notes),
        ]
    }
}

struct ClashJob: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
    var startsAt: String?
    var endsAt: String?
    var status: String
}

struct ClientChoice: Codable, Hashable, Sendable {
    var client: String
    var billingAddressId: Int?
}

struct BillingAddress: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var label: String
    var organisation: String
    var address: String
}

struct NewJob: Codable, Sendable {
    var addresses: [BillingAddress]
    var clients: [ClientChoice]
    var others: [ClashJob]
    var initial: JobForm
}

struct JobDetail: Codable, Sendable {
    var booking: Job
    var addresses: [BillingAddress]
    var clients: [ClientChoice]
    var others: [ClashJob]
    var albums: [AlbumRef]
    var invoices: [LinkableInvoice]
    var initial: JobForm

    struct LinkableInvoice: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var number: String
        var billToName: String
        var total: Int
    }
}

struct Enquiry: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var name: String
    var email: String
    var phone: String
    var eventDate: String?
    var location: String
    var message: String
    var createdAt: String
    var read: Bool
    var archived: Bool
    var bookingId: Int?
}

struct EnquiryList: Codable, Sendable { var enquiries: [Enquiry] }

// MARK: Invoices

struct InvoiceSender: Codable, Hashable, Sendable {
    var name: String
    var address: String
    var phone: String
    var email: String
}

struct InvoiceItem: Codable, Hashable, Sendable {
    var description: String
    var quantity: Double
    var rate: Int
}

struct InvoiceDiscount: Codable, Hashable, Sendable {
    enum Kind: String, Codable, Sendable { case percent, amount }
    var kind: Kind
    var value: Double
}

struct InvoiceSummary: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var number: String
    var jobs: [JobRef]
    var billToName: String
    var issueDate: String
    var dueDate: String?
    var total: Int
    var paidAt: String?
    var paidAmount: Int
    var state: InvoiceState
    var imported: Bool
    var style: String

    var owed: Int { max(0, total - paidAmount) }
}

struct InvoiceList: Codable, Sendable {
    var invoices: [InvoiceSummary]
    var stats: Stats
    struct Stats: Codable, Sendable {
        var outstanding: Int
        var unpaidCount: Int
        var overdue: Int
        var overdueCount: Int
        var paidThisYear: Int
        var paidThisYearCount: Int
        var drafted: Int
        var draftCount: Int
        var year: String
    }
}

/// An invoice as it's edited: everything printed on it, and its jobs.
struct InvoiceDraft: Codable, Hashable, Sendable {
    var number: String
    var bookingIds: [Int]
    var billingAddressId: Int?
    var issueDate: String
    var dueDate: String?
    var billToName: String
    var billToAddress: String
    var sender: InvoiceSender
    var paymentDetails: String
    var notes: String
    var items: [InvoiceItem]
    var discount: InvoiceDiscount?
    var style: String
    var paidAt: String?
    var paidAmount: Int
    var draft: Bool
    var imported: Bool

    var total: Int { Money.total(items, discount) }
}

struct InvoiceJob: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
    var client: String
    var billingAddressId: Int?
    var startsAt: String?
    var endsAt: String?
    var status: String
}

struct InvoiceSettings: Codable, Hashable, Sendable {
    var sender: InvoiceSender
    var paymentDetails: String
    var notes: String
    var itemDescription: String
    var hourlyRate: Int
    var style: String
}

/// What the invoice editor needs, for a new invoice or one being changed.
struct InvoiceEditorData: Codable, Sendable {
    var initial: InvoiceDraft
    /// Copied from another invoice, so its lines shouldn't be filled in from the jobs.
    var duplicate: Bool
    var addresses: [BillingAddress]
    var jobs: [InvoiceJob]
    var clients: [ClientChoice]
    var themes: [ThemeSummary]
    var invoiceSettings: InvoiceSettings
}

struct InvoiceDetail: Codable, Sendable {
    var invoice: InvoiceDraft
    var state: InvoiceState
    var linked: [Linked]
    var addresses: [BillingAddress]
    var jobs: [InvoiceJob]
    var clients: [ClientChoice]
    var themes: [ThemeSummary]
    var invoiceSettings: InvoiceSettings

    struct Linked: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var title: String
        var startsAt: String?
    }

    var editor: InvoiceEditorData {
        InvoiceEditorData(
            initial: invoice, duplicate: false, addresses: addresses, jobs: jobs, clients: clients, themes: themes,
            invoiceSettings: invoiceSettings)
    }
}

struct InvoicingSettings: Codable, Sendable {
    var current: InvoiceSettings
    var rate: String
    var addresses: [BillingAddress]
    var themes: [ThemeSummary]
}

struct TaxYear: Codable, Sendable {
    var year: Int
    var basis: String
    var label: String
    var years: [Choice]
    var invoices: [Row]
    var total: Int
    var unpaid: Int

    struct Choice: Codable, Hashable, Sendable {
        var value: Int
        var label: String
    }
    struct Row: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var number: String
        var client: String
        var jobs: String
        var issueDate: String
        var dueDate: String?
        var paidAt: String?
        var paidAmount: Int
        var total: Int
        var imported: Bool
    }
}

// MARK: Dashboard and search

struct Dashboard: Codable, Sendable {
    var attention: Attention
    var comingUp: [Job]
    var aheadDays: Int
    var nextAfter: Job?
    var money: MoneyStats?
    var activity: Activity

    struct Attention: Codable, Sendable {
        var overdue: [InvoiceSummary]
        var deliver: [Job]
        var invoice: [Job]
        var unopened: [Unopened]
        var isEmpty: Bool { overdue.isEmpty && deliver.isEmpty && invoice.isEmpty && unopened.isEmpty }
    }
    struct Unopened: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var title: String
        var slug: String
        var publishedAt: String
        var expiresAt: String?
    }
    struct MoneyStats: Codable, Sendable {
        var outstanding: Int
        var unpaidCount: Int
        var overdue: Int
        var overdueCount: Int
        var paidThisMonth: Int
        var paidThisMonthCount: Int
        var paidThisTaxYear: Int
        var paidThisTaxYearCount: Int
        var taxYear: String
    }
    struct Counts: Codable, Sendable {
        var views: Int
        var photoDownloads: Int
        var albumDownloads: Int
        var downloads: Int { photoDownloads + albumDownloads }
    }
    struct Top: Codable, Hashable, Identifiable, Sendable {
        var id: Int
        var title: String
        var slug: String
        var views: Int
        var photoDownloads: Int
        var albumDownloads: Int
    }
    struct Totals: Codable, Sendable {
        var albums: Int
        var photos: Int
        var bytes: Int
        var views: Int
        var photoDownloads: Int
        var albumDownloads: Int
    }
    struct Activity: Codable, Sendable {
        var week: Counts
        var previousWeek: Counts
        var top: [Top]
        var recent: [AlbumSummary]
        var totals: Totals
    }
}

struct SearchEntry: Codable, Hashable, Sendable, Identifiable {
    var kind: String
    var title: String
    var detail: String
    var href: String
    var keywords: String
    var id: String { "\(kind) \(href) \(title)" }
}

/// What the Home Screen and Lock Screen widgets show.
struct WidgetSummary: Codable, Sendable {
    var site: Site
    var generatedAt: String
    var theme: String
    var siteScheme: String
    var jobs: [WidgetJob]
    var money: Money
    var activity: Activity
    var todo: Todo
    var features: Shown

    struct Site: Codable, Sendable {
        var title: String
        var url: String
    }
    struct WidgetJob: Codable, Sendable, Hashable {
        var title: String
        var client: String
        var location: String
        var day: String
        var weekday: String
        var date: String
        var time: String
        var daysUntil: Int
        var when: String
        var tentative: Bool
        var url: String
    }
    struct Money: Codable, Sendable {
        var outstanding: String
        var unpaidCount: Int
        var overdue: String
        var overdueCount: Int
        var paidThisMonth: String
        var paidThisMonthCount: Int
        var paidThisTaxYear: String
        var taxYear: String
    }
    struct Activity: Codable, Sendable {
        var views: Int
        var downloads: Int
        var previousViews: Int
        var previousDownloads: Int
        var daily: [Day]
        var top: [Top]
        struct Day: Codable, Sendable, Hashable {
            var day: String
            var views: Int
            var downloads: Int
        }
        struct Top: Codable, Sendable, Hashable {
            var title: String
            var views: Int
            var downloads: Int
        }
    }
    struct Todo: Codable, Sendable {
        var count: Int
        var tasks: [Task]
        struct Task: Codable, Sendable, Hashable {
            var label: String
            var detail: String
            var kind: String
            var url: String
        }
    }
    struct Shown: Codable, Sendable {
        var jobs: Bool
        var invoices: Bool
    }
}

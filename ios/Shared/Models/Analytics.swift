import Foundation

struct AnalyticsData: Codable, Sendable {
    var insights: Insights
    var audience: Audience
    var business: Business
    var presets: [Preset]

    struct Preset: Codable, Hashable, Sendable, Identifiable {
        var id: String
        var label: String
    }

    struct Insights: Codable, Sendable {
        var range: Range
        var stats: Stats
        var previous: Previous?
        var monthly: [Month]
        var byClient: [Share]
        var byBilling: [Share]
        var gallery: Galleries

        struct Range: Codable, Sendable {
            var period: String
            var from: String
            var to: String
            var label: String
        }
        struct Stats: Codable, Sendable {
            var paid: Int
            var invoiced: Int
            var uninvoiced: Int
            var tentative: Int
            var booked: Int
            var jobs: Int
            var averageJob: Int?
            var daysToPayment: Double?
        }
        struct Previous: Codable, Sendable {
            var label: String
            var paid: Int
            var booked: Int
            var jobs: Int
            var averageJob: Int?
        }
        struct Month: Codable, Sendable, Identifiable {
            var key: String
            var short: String
            var long: String
            var year: String?
            var future: Bool
            var values: Values
            var jobs: Int
            var id: String { key }
            struct Values: Codable, Sendable {
                var paid: Int
                var invoiced: Int
                var booked: Int
                var tentative: Int
                var total: Int { paid + invoiced + booked + tentative }
            }
        }
        struct Galleries: Codable, Sendable {
            var trackingSince: String?
            var weeks: [Week]
            var totals: Counts
            var top: [Top]
        }
        struct Counts: Codable, Sendable {
            var views: Int
            var photos: Int
            var albums: Int
        }
        struct Week: Codable, Sendable, Identifiable {
            var key: String
            var label: String
            var views: Int
            var photos: Int
            var albums: Int
            var id: String { key }
        }
        struct Top: Codable, Sendable, Identifiable {
            var id: Int
            var title: String
            var views: Int
            var photos: Int
            var albums: Int
        }
    }

    struct Audience: Codable, Sendable {
        var trafficSince: String?
        var galleries: Visits
        var portfolio: Portfolio
        var delivery: Delivery
        var favourites: [FavouritePhoto]

        struct Visits: Codable, Sendable {
            var sources: [Share]
            var devices: [Share]
        }
        struct Portfolio: Codable, Sendable {
            var views: Int
            var enquiries: Int
            var conversion: Double?
            var months: [Month]
            var sources: [Share]
            var devices: [Share]
            struct Month: Codable, Sendable, Identifiable {
                var month: String
                var views: Int
                var enquiries: Int
                var id: String { month }
            }
        }
        struct Delivery: Codable, Sendable {
            var published: Int
            var opened: Int
            var downloadedFrom: Int
            var hoursToView: Double?
            var hoursToDownload: Double?
            var downloadRate: Double?
            var downloadRateSince: String?
            var unopened: [Dashboard.Unopened]
        }
    }

    struct Business: Codable, Sendable {
        var enquiries: Enquiries
        var leadTime: LeadTime
        var seasonality: Seasonality
        var hourly: Hourly
        var clients: Clients

        struct Enquiries: Codable, Sendable {
            var received: Int
            var read: Int
            var jobs: Int
            var confirmed: Int
            var paid: Int
            var hoursToRead: Double?
            var value: Int
        }
        struct LeadTime: Codable, Sendable {
            var counted: Int
            var medianDays: Int?
            var buckets: [Share]
        }
        struct Seasonality: Codable, Sendable {
            var months: [Month]
            var weekdays: [Weekday]
            struct Month: Codable, Sendable, Identifiable {
                var key: String
                var label: String
                var jobs: Int
                var money: Int
                var id: String { key }
            }
            struct Weekday: Codable, Sendable, Identifiable {
                var key: String
                var label: String
                var jobs: Int
                var id: String { key }
            }
        }
        struct Hourly: Codable, Sendable {
            var rate: Int?
            var hours: Double
            var jobs: Int
            var byClient: [Share]
        }
        struct Clients: Codable, Sendable {
            var clients: Int
            var new: Int
            var returning: Int
            var returningShare: Double?
            var byYear: [Year]
            struct Year: Codable, Sendable, Identifiable {
                var key: String
                var label: String
                var new: Int
                var returning: Int
                var id: String { key }
            }
        }
    }
}

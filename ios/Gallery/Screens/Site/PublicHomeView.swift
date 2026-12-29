import SwiftUI

/// The homepage as visitors see it.
struct PublicHomeView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        let look = app.session?.appearance.site
        SitePage(theme: look?.theme ?? "", scheme: look?.scheme ?? "system") {
            ResourceView("home", as: Homepage.self) { HomeContent(data: $0) }
        }
        .navigationTitle(app.session?.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                if let api = app.api { ShareLink(item: api.page("/")) }
            }
        }
    }
}

private struct HomeContent: View {
    var data: Homepage
    @State private var viewing: Photo?
    @Namespace private var zoom
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.horizontalSizeClass) private var width

    private var words: Homepage.Words { data.settings }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 56) {
                hero
                VStack(alignment: .leading, spacing: 56) {
                    if let featured = data.featured { collection(featured) }
                    if !data.albums.isEmpty { galleries }
                    about
                    Text(copyright).font(.footnote).foregroundStyle(palette.muted)
                }
                .padding(.horizontal, width == .compact ? 16 : 32)
                .padding(.bottom, 40)
            }
            .frame(maxWidth: 1200)
            .frame(maxWidth: .infinity)
        }
        .background(palette.background)
        .fullScreenCover(item: $viewing) { photo in
            PhotoViewer(photos: data.featured?.photos ?? [], current: photo.id).navigationTransition(.zoom(sourceID: photo.id, in: zoom))
        }
    }

    private var copyright: String {
        words.copyright.replacing("{year}", with: String(Calendar.current.component(.year, from: .now))).replacing("{title}", with: words.siteTitle)
    }

    private var hero: some View {
        ZStack(alignment: .bottomLeading) {
            if let version = words.heroImage {
                HeroImage(version: version, large: width == .regular)
                    .overlay { LinearGradient(colors: [.clear, .black.opacity(0.65)], startPoint: .center, endPoint: .bottom) }
            }
            VStack(alignment: .leading, spacing: 14) {
                let lines = words.heroTitle.split(separator: "\n").map(String.init).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                        let size: CGFloat = width == .compact ? 40 : 60
                        Text(line).font(
                            index % 2 == 1 ? .slantedHeading(size, relativeTo: .largeTitle) : .heading(size, relativeTo: .largeTitle))
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                if !words.heroDescription.isEmpty { Text(words.heroDescription).font(.body) }
            }
            .foregroundStyle(words.heroImage == nil ? palette.text : .white)
            .padding(width == .compact ? 20 : 40)
        }
        .frame(height: words.heroImage == nil ? nil : (width == .compact ? 460 : 560))
        .frame(maxWidth: .infinity, alignment: .leading)
        .clipped()
    }

    private func heading(_ small: String, _ title: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(small).font(.footnote).foregroundStyle(palette.muted)
            Text(title).font(.heading(32, relativeTo: .title)).accessibilityAddTraits(.isHeader)
        }
    }

    private func collection(_ featured: Homepage.Featured) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            heading("Featured collection", featured.title)
            if !featured.descriptionHtml.isEmpty { Text(RichText.text(featured.descriptionHtml)).foregroundStyle(palette.muted) }
            if featured.locked {
                Button { open(featured.slug) } label: {
                    PhotoTile(image: featured.cover, size: .medium, ratio: 3 / 2, corner: 12)
                        .overlay {
                            Label("Password protected", systemImage: "lock").padding(12).glassEffect(.regular, in: .capsule)
                        }
                }
                .buttonStyle(.plain)
            } else if featured.photos.isEmpty {
                Text("Photos from this collection will appear here soon.").foregroundStyle(palette.muted)
            } else {
                PhotoWall(photos: featured.photos, layout: featured.layout, open: { viewing = $0 }, zoom: zoom)
            }
            Button("View Full Collection" + (featured.total > 0 ? " (\(featured.total))" : "")) { open(featured.slug) }
                .buttonStyle(.glass)
                .controlSize(.large)
        }
    }

    private var galleries: some View {
        VStack(alignment: .leading, spacing: 18) {
            heading(data.featured == nil ? "Portfolio" : "Explore more", "Galleries")
            if !words.galleriesIntro.isEmpty { Text(words.galleriesIntro).foregroundStyle(palette.muted) }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: width == .compact ? 150 : 240), spacing: 16, alignment: .top)], spacing: 24) {
                ForEach(data.albums) { album in
                    Button { open(album.slug) } label: {
                        VStack(alignment: .leading, spacing: 8) {
                            PhotoTile(image: album.cover, size: .medium, ratio: 4 / 5, corner: CGFloat(app.session?.appearance.radius ?? 0))
                                .overlay(alignment: .topTrailing) {
                                    if album.locked {
                                        Image(systemName: "lock.fill").font(.footnote).padding(9).glassEffect(.clear, in: .circle).padding(8)
                                            .accessibilityLabel("Password protected")
                                    }
                                }
                            Text(album.title).font(.heading(19)).foregroundStyle(palette.text).multilineTextAlignment(.leading)
                            Text(Format.list(album.date.map(Format.shortDay), album.count.map { Format.plural($0, "photo") }))
                                .font(.footnote).foregroundStyle(palette.muted)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var about: some View {
        VStack(alignment: .leading, spacing: 18) {
            if !words.aboutTitle.isEmpty || !words.aboutText.isEmpty {
                heading(words.siteTitle, words.aboutTitle)
                Text(words.aboutText).foregroundStyle(palette.muted)
            }
            if words.showContactOnHome { ContactLinks(email: words.contactEmail, phone: words.contactPhone) }
            if words.features[.enquiries] { EnquiryForm() }
        }
    }

    private func open(_ slug: String) { router.push(.gallery(slug: slug, preview: true)) }
}

/// The homepage's own form, which works: what's sent arrives under Enquiries.
private struct EnquiryForm: View {
    @State private var values: [String: String] = [:]
    @State private var problem: APIError?
    @State private var isSending = false
    @State private var isSent = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Make an enquiry").font(.heading(22)).accessibilityAddTraits(.isHeader)
            if isSent {
                Label("Thank you — your enquiry has been sent. You’ll hear back by email soon.", systemImage: "checkmark")
            } else {
                if let problem, problem.field == nil { Notice(problem.localizedDescription, kind: .danger) }
                field("Name", "name").textContentType(.name)
                field("Email", "email").keyboardType(.emailAddress).textInputAutocapitalization(.never).textContentType(.emailAddress)
                field("Phone (optional)", "phone").keyboardType(.phonePad)
                DayField("Date (optional)", day: binding("eventDate"))
                field("Location (optional)", "location")
                field("Message", "message", prompt: "What would you like photographed?", lines: 4...10)
                Button(action: send) {
                    if isSending { ProgressView() } else { Text("Send Enquiry").foregroundStyle(palette.onTint) }
                }
                .buttonStyle(.glassProminent)
                .controlSize(.large)
                .disabled(isSending)
            }
        }
        .padding(20)
        .background(palette.card, in: .rect(cornerRadius: 18))
        .padding(.top, 12)
    }

    private func binding(_ name: String) -> Binding<String> { Binding { values[name] ?? "" } set: { values[name] = $0 } }

    private func field(_ label: String, _ name: String, prompt: String = "", lines: ClosedRange<Int>? = nil) -> some View {
        TextInput(
            label, text: binding(name), prompt: prompt, error: problem?.field == name ? problem?.localizedDescription : nil, lines: lines
        )
        .padding(12)
        .background(palette.surface, in: .rect(cornerRadius: 12))
    }

    private func send() {
        guard let api = app.api else { return }
        isSending = true
        problem = nil
        Task {
            defer { isSending = false }
            do {
                try await api.post("home", .object(values.mapValues(JSONValue.string)))
                withAnimation { isSent = true }
            } catch {
                problem = error as? APIError
                if problem == nil { app.failed(error) }
            }
        }
    }
}

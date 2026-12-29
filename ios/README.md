# Gallery for iPhone and iPad

Runs your [Client Gallery](../README.md) site from an iPhone or iPad: galleries and uploads, jobs,
invoices, enquiries, analytics and every setting, plus your public pages as visitors see them. It
needs iOS 26 or later and connects to your own site; there’s no other server.

It also has:

- **Widgets** for the Home Screen and Lock Screen: Overview, Jobs, Money, Activity and To-Do.
- **Sharing** photos and videos from any app straight into an album.
- **Siri, Shortcuts and Spotlight**: “Next job in Gallery”, New Job, Add Photos to Album, Mark Invoice
  as Paid and more. Search on the Home Screen finds your galleries, jobs and invoices.
- **Reading offline**: jobs that aren’t finished, unpaid invoices and anything you’ve opened lately.
  Making changes needs a connection.

## Put it on your phone

It isn’t on the App Store yet, so you build it yourself with Xcode 27 or later. A free Apple ID will
do.

1. In Xcode, open **Settings → Accounts** and add your Apple ID.
2. Copy `Config/Local.example.xcconfig` to `Config/Local.xcconfig` and fill in your team and a bundle
   prefix of your own. Git ignores that file.
3. Open `Gallery.xcodeproj`, plug in your phone, choose it at the top of the window and press Run.
4. The first time, turn on **Settings → Privacy & Security → Developer Mode** on the phone, then trust
   yourself under **Settings → General → VPN & Device Management**.

Then enter your site’s address and sign in on the page it shows. The site has to be a version with
the app’s API, with **iPhone App** on under Settings → Features.

With a free Apple ID, Apple makes the app stop opening after seven days until you run it from Xcode
again. A paid developer account lasts a year, and is needed for TestFlight and the App Store.

## Good to know

- Signing in happens on your site, so passkeys and saved passwords work and the app never sees them. It
  keeps a token in the Keychain. Sign a lost phone out from the website, under **Apps → iPhone App**.
- The site has to be on `https`, except on your own network (`localhost`, `.local` or a private
  address).
- Notifications still come from the website’s Home Screen app or Discord; the app sets which ones you
  get.
- HEIC and RAW photos are sent as JPEGs, because the site doesn’t take them.
- A long upload carries on for a while in the background, but iOS will stop it eventually, so keep the
  app open for a big one.

## Working on it

| Folder           | What’s in it                                                                       |
| ---------------- | ---------------------------------------------------------------------------------- |
| `Shared`         | The API, models, colours, offline copies and uploads, for every target             |
| `Gallery`        | The app: `App` (state, navigation, signing in), `Components`, `Screens`, `Intents` |
| `GalleryWidgets` | The widgets                                                                        |
| `GalleryShare`   | The share extension                                                                |
| `GalleryTests`   | Unit tests, with answers saved from a sample site in `Fixtures`                    |
| `GalleryUITests` | Tests that tap through the app against a running site                              |

The unit tests need nothing running:

```sh
xcodebuild test -project Gallery.xcodeproj -scheme Gallery \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' -only-testing:GalleryTests
```

The UI tests need a site made for the purpose, since they add to it. They expect the sample albums
“Coastal Light” (the first one made) and “Harbour Wedding” (password `harbour`), an enquiry, and a few
photos in the simulator’s library:

```sh
export TEST_RUNNER_GALLERY_SITE=http://localhost:3000
export TEST_RUNNER_GALLERY_TOKEN=gal_…          # an app token
export TEST_RUNNER_GALLERY_PASSWORD=…           # the admin password
xcodebuild test -project Gallery.xcodeproj -scheme Gallery \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' -only-testing:GalleryUITests
```

In a debug build, `GALLERY_SITE` and `GALLERY_TOKEN` in the environment sign the app in, and
`GALLERY_OPEN` opens a page (`portfolio-gallery://jobs/3`).

# Menu photos

A menu is a photograph of a printed card, so a business shows photos of its menu on its public page
instead of a link. The owner uploads one or more images, sets the order, and a visitor taps one to
read it full size.

## What the customer sees

A "Menu" card sits under the three quick actions (review, WhatsApp, call) and above the offers card.
It shows the photos as thumbnails in the owner's order, with a line saying to tap for full size.
Tapping opens a dark full-screen viewer with the photo, a page count, Previous and Next when there is
more than one, and Close.

The viewer is built for a thumb first. Swiping left or right turns the page; a mostly vertical drag
scrolls the photo instead of turning it, so a tall menu card can still be read. Previous and Next
stay for anyone who does not swipe, the arrow keys do the same on a keyboard, Escape closes it, and
focus moves into the viewer on open, stays inside it while it is open, and returns to the thumbnail
that opened it on close. It renders in a portal on `document.body`, so no ancestor can clip it, and
the page behind it does not scroll while it is open.

When a business has a menu **link** and no photos, nothing changes: the link still appears with the
other destination buttons. Once photos exist, the link is hidden so the same menu does not appear
twice. Deleting every photo brings the link back.

## What the owner does

`My page → Menu photos` in the dashboard. "Add menu photos" opens the system picker, accepts several
at once, and shows the grid with the position number on each photo. Each photo has move earlier,
move later and remove. The order is the order on the page.

- Up to 12 photos per business.
- Each photo is resized in the browser before it is sent: longest edge 2000 px, JPEG, stepping the
  quality down until it is under 700 KB. A 4 MB phone photo becomes a few hundred KB, which is what
  makes the page quick on a phone and keeps the request inside the API's JSON limit.
- Editing is gated by the subscription like the rest of the page editor. Existing photos stay live
  when a plan lapses.

## Storage: public, and deliberately not the private bucket

Photos go through the existing storage provider with the prefix `menu`. On Supabase that is the
public image bucket (`SUPABASE_STORAGE_BUCKET`, the same one logos use). They never go near
`DB_SYNC_BUCKET` (`tapgrow-private`), which exists only for the database snapshot. A menu photo is
public by design: it is on a public page. The snapshot contains every email address and password hash
in the product, so the two must not share a bucket, in either direction.

## The Android app

The APK is a Capacitor shell around the live site, so the uploader is the same page. The input is a
real `<input type="file" accept="image/*" multiple>`, deliberately **without** the `capture`
attribute: Android WebView then opens the normal file chooser, which offers the gallery, Files and
the camera, with no storage permission needed.

`MainActivity` sets a custom WebChromeClient that extends Capacitor's `BridgeWebChromeClient`, and
that class implements `onShowFileChooser` (`BridgeWebChromeClient.java:276` in the installed
Capacitor 7 package), so the chooser is inherited rather than replaced. If a future Android change
breaks file inputs, that inheritance is the first thing to check.

Verified in the sandbox: the input is a real file input, the handler is inherited, the manifest needs
no new permission, and the upload path is exercised end to end by a browser test that sets files on
the input. Not verified: an actual Android device, because there is no emulator here. On-device
confirmation is: open the app, My page, Add menu photos, and the Android chooser should appear.

## Data and endpoints

`business_menu_images` (sqlite `0011_business_menu_images.sql`, Postgres mirror the same number):
one row per photo with `storage_key`, `url`, `content_type`, `byte_size`, `width`, `height` and
`position`, scoped by `business_id`.

- `GET /api/businesses/:id/menu-images` (member)
- `POST /api/businesses/:id/menu-images` (member, entitled) one photo per request
- `PATCH /api/businesses/:id/menu-images/order` (member, entitled) the full list of ids, which must
  match exactly what exists
- `DELETE /api/businesses/:id/menu-images/:id` (member, entitled) removes the row, then the stored
  object, then closes the gap in the positions

The public page payload carries `menuImages`, so the page needs one request, not two. Every change is
written to `audit_logs`.

## Validation

Only PNG, JPEG and WebP, and only when the bytes really are that format: the data URL's declared type
is checked, then the magic bytes. SVG is refused because it can carry script. The decoded photo is
capped at 1,000,000 bytes, comfortably inside the 2 MB JSON body limit.

## Tests

`tests/api/menu.test.ts`: two uploads land in order and appear on the public page and in the business
detail; reorder works and a mismatched list is refused; removal closes the gap and a second removal is
404; an SVG, a text file and a PNG-labelled non-image are refused; the twelfth photo is accepted and
the thirteenth is a 409; a non-member gets 403 on read and write; a business with no photos still has
its menu link.

# NodCut pilot: one restaurant, kitchen printing, online orders

How this fork of OrderRestro is set up for the pilot restaurant (YesPOS
Windows terminal, Xprinter XP-80TS by USB at the till, Xprinter XP-80T on the
LAN in the kitchen) and how the NodCut website and Telegram bot send orders
into it. Everything below was added on top of upstream; the upstream docs
still apply for the rest.

## What was added

| Piece | Where |
|---|---|
| Automatic kitchen-ticket printing with retry | `apps/backend/src/modules/orders/kitchen-print/` |
| `KitchenPrinterPort` (hexagonal port) + ESC/POS TCP/USB adapter | same folder |
| Cyrillic code pages CP866 / CP1251 and Uzbek letter fallbacks | `apps/backend/src/modules/orders/escpos/codepages.ts`, `encoder.ts` |
| `*** ONLINE / DOSTAVKA ***` banner, phone and address on kitchen tickets | `apps/backend/src/modules/orders/escpos-receipt.ts` |
| Online ordering page (Uzbek / Russian, phone-first) | `/online/<kiosk token>` — `apps/web/app/online`, `apps/web/components/online` |
| DELIVERY + contact on the public kiosk order endpoint | `packages/types/src/orders.ts`, `apps/backend/src/modules/public/public-kiosk.service.ts` |
| Env switches | `.env.example` (`KITCHEN_*`, `ONLINE_DELIVERY_ENABLED`) |

## 1. Server at the restaurant: on the YesPOS itself

The restaurant buys no new hardware, so the YesPOS till is both the server and
the till. Use upstream's **Windows embedded mode** (`windows/msix/`): one
installer that runs portable PostgreSQL 16, Node, the backend and the web app
as hidden child processes. No Docker, WSL or Hyper-V (`windows/msix/README.md`).

### Before the visit: check the till

On the YesPOS: Settings → System → About.

- **RAM ≥ 4 GB** (Postgres + backend + web use about 0.7–1 GB beside Windows
  and Chrome). With 2 GB it will be slow: stop here and rethink.
- **≥ 10 GB free disk** (installer asks for 4 GB, plus database and logs).
- 64-bit Windows 10 1809+ (they have 22H2, fine). The "not activated"
  watermark does not stop anything technically. A licence is the restaurant's
  matter. Windows 10 no longer gets free security updates; the Cloudflare
  tunnel is outbound-only, so nothing on the till is opened to the internet.

### Build the installer from this fork

The package has to contain our changes, so build it from the `nodcut-pilot`
branch, not from upstream's release. The build needs Windows. No Windows PC is
needed locally: GitHub Actions does it.

1. Push this fork to GitHub (public: also covers the AGPL source offer).
2. Actions → **Windows MSIX build** → Run workflow → branch `nodcut-pilot`.
3. Download the artifact **OrderRestro-embedded-server-msix-…**: it holds
   `OrderRestro.msix`, `Install-OrderRestro.cmd`, `Install-OrderRestro.ps1`
   (self-signed test certificate; the installer trusts it once with UAC).

Local alternative on any Windows PC (.NET 8 SDK + Windows SDK):
`cd windows/msix; ./build-windows-msix.ps1 -IncludeEmbeddedServer -SelfSignedTest`.

### Install on the YesPOS

1. Copy the three files to a folder (USB stick), double-click
   `Install-OrderRestro.cmd`, answer Yes once.
2. Choose **Start on this computer**. First start prepares the database (2–5 min).
3. Owner account: the setup token is in
   `%LOCALAPPDATA%\OrderRestro\server\setup-token.txt`, next to `backend.env`
   (`ServerPaths.DataDir`). If it is not there, Windows redirected the packaged
   app's folder: look under `%LOCALAPPDATA%\Packages\*OrderRestro*\LocalCache`.
4. Choose country **Uzbekistan**, currency **UZS**, time zone **Asia/Tashkent**.
   Prices then show as whole sum ("35 000 soʻm").
5. Our switches: open `backend.env` (same folder) in Notepad and append

   ```
   KITCHEN_AUTO_PRINT=true
   ONLINE_DELIVERY_ENABLED=true
   ```

   then right-click the tray icon → Exit and start OrderRestro again. The
   launcher passes every line of `backend.env` to the backend on each start
   (`ServerSupervisor.ReadBackendEnv`), and only writes it on first run, so the
   lines survive updates.
6. Startup: OrderRestro must be running for orders to work (closing its
   window only minimizes it to the tray). Put it in the Startup folder
   (`Win+R` → `shell:startup` → shortcut to OrderRestro), and set Windows
   power options to **never sleep**.

Daily use: staff work in Chrome (section 3) on `http://localhost:1995`, not
in the OrderRestro window. The OrderRestro window prints receipts through a
print dialog every time, and Chrome with `--kiosk-printing` does not.

### Backups

Everything is on one machine, so set this up before go-live. Upstream has
built-in S3 backups (Settings → Backups, or `S3_BACKUP_*` in `backend.env`).
Cloudflare R2's free tier works and costs nothing at this size. Without that,
copy a backup to a USB stick weekly. Agree in writing who does it.

### Menu

Menu → **Import CSV**. `docs/nodcut-pilot/menu-template.csv` is a 15-line
Uzbek example (replace the rows with the real menu; `station` creates kitchen
stations, which is what routes a ticket to a printer later). Prices are tax
inclusive.

## 2. Kitchen printer (Xprinter XP-80T, LAN)

1. Find its IP: printer off → hold FEED → power on → the self-test page prints
   the IP. Reserve that IP on the router.
2. Settings → **Printer**: connection **Network**, host = that IP, port 9100,
   paper 80 mm, character set **CP866 — Cyrillic (Russian / Uzbek)** (if
   Cyrillic prints as garbage on this unit, try **WPC1251**). Press **Test
   print**: the slip must show the column ruler and the sample letters.
3. `KITCHEN_AUTO_PRINT=true` in `.env` (already set above). Every new kitchen
   ticket now prints by itself:
   - Printing is **decoupled from order creation**. Tickets are created inside
     the order's transaction; a background service picks up unprinted tickets
     half a second later and every 10 s. A printer that is off or unplugged can
     never block or fail an order.
   - **Retry with backoff.** A failed ticket is retried after 10 s, 20 s, 40 s …
     up to every 5 min for `KITCHEN_PRINT_RETRY_MINUTES` (default 4 h). The
     backend log says why (`Printer at 192.168.1.50:9100 did not answer`). The
     KDS still shows the ticket and **Print** on it works as before.
   - **Never twice.** The same claim-before-send guard as the manual Print
     button is used; a hand print and the auto print cannot both go out.
   - Online orders that still wait for staff acceptance are **not** printed
     until accepted. Online orders print with a `*** ONLINE / DOSTAVKA ***` (or
     `OLIB KETISH`) banner plus the guest's phone and address.
4. Optional: `KITCHEN_PRINTER_HOST=<ip>` in `.env` overrides Settings → Printer
   for all branches (headless installs). Leave it unset when staff manage the
   printer in Settings.

Uzbek text: Latin `oʻ`/`gʻ` print as `o'`/`g'`; Cyrillic `Қ Ғ Ҳ` are not in
CP866 and print as `К Г Х` rather than `?`.

## 3. Receipt printer (Xprinter XP-80TS, USB on the YesPOS)

Unchanged upstream behaviour: receipts print from the browser through the
Windows driver. Install Chrome (free; the till only has Yandex Browser) and on
the YesPOS create a shortcut:

```
"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --kiosk-printing http://localhost:1995
```

`--kiosk-printing` skips the print dialog and uses the Windows default printer
(set the XP-80TS as default, 80 mm paper, no margins). The USB cash drawer
hangs off the XP-80TS; the driver's "open drawer" option fires it on print.

## 4. Online orders: website and Telegram

The public page is `https://order.<domain>/online/<kiosk token>`.

1. Settings → **Customer kiosk** → **Enable kiosk**. The address shown is
   `/kiosk/<token>`; the online page uses the **same token** at
   `/online/<token>`. Leave "Take away" on; "Eat here" is irrelevant for the
   online page. (The in-store kiosk itself need not be used.)
2. `ONLINE_DELIVERY_ENABLED=true` adds a **Yetkazib berish / Доставка** choice
   with a required address. Without it the page offers takeaway only.
3. Expose the till with a Cloudflare Tunnel (free, outbound-only, no static
   IP): in the Cloudflare dashboard create a tunnel, route `order.<domain>` →
   `http://localhost:1995`, then on the YesPOS install `cloudflared` for
   Windows and run, as administrator, `cloudflared service install <token>`.
   It runs as a Windows service and starts with Windows. (On a Docker server
   use `docker-compose.override.example.yml` instead.) Staff keep using
   `http://localhost:1995`; the tunnel is only for the public online page.
4. What an online order does: it is created as **TAKEAWAY** or **DELIVERY**,
   channel ONLINE, with the guest's name and phone (and address), and waits as
   **pending** (dashboard notification "New online order — accept?"). Staff
   phone the guest, press **Accept** → the kitchen ticket is created and
   auto-printed. **Reject** cancels it. Settings → branch **Auto-confirm
   orders** skips the call-back step once the restaurant trusts the flow.
5. Anti-abuse for the pilot: phone number required, 20 orders/min per IP on
   the endpoint, staff confirm by phone. The token URL is the only credential:
   **Create new address** in the kiosk card rotates it (update the website
   button and the bot).

### NodCut website button

One link, no secrets in the site files:

```html
<a class="btn" href="https://order.<domain>/online/<kiosk token>">Buyurtma berish</a>
```

### Telegram bot (configured in app.nodcut.com, no code here)

In the bot settings add a **menu button / Web App** pointing at the same URL.
The page detects Telegram's Web App bridge and expands to full height; it
works the same in a normal browser.

## 5. Go-live checklist

- [ ] YesPOS RAM ≥ 4 GB checked; OrderRestro installed in embedded mode, in
      Startup, sleep disabled; `http://localhost:1995/api/health` answers.
- [ ] `backend.env` has `KITCHEN_AUTO_PRINT=true`, `ONLINE_DELIVERY_ENABLED=true`.
- [ ] Reboot the till → OrderRestro and cloudflared come back by themselves.
- [ ] Backups configured and one restore tried.
- [ ] Real menu imported; kitchen stations set.
- [ ] Settings → Printer: Network, IP, CP866; **Test print** OK.
- [ ] Create a test dine-in order on the YesPOS → ticket prints in the kitchen
      within ~1 s; unplug the printer, create another order → order still
      succeeds, ticket prints when the printer is back.
- [ ] Place a test order from `/online/<token>` on a phone → appears as pending →
      Accept → ticket prints with `*** ONLINE / ... ***`, phone and address.
- [ ] Receipt prints from Chrome on the YesPOS via `--kiosk-printing`.
- [ ] Run in parallel with the current system for a day before switching.

Out of scope for the pilot (upstream has nothing for Uzbekistan here): fiscal
receipts (OFD), Payme/Click/Uzum payments, delivery aggregators, (Uzbek UI is done.)

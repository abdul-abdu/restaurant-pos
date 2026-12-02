"use client";

// Public online-ordering page for a restaurant's website button and Telegram
// bot menu button. Phone-first, Uzbek / Russian, no account: menu -> basket ->
// name + phone (+ address for delivery) -> order number. Uses the same public
// kiosk endpoints and token as the in-store kiosk; the only differences are
// the contact block (which makes the server create a TAKEAWAY / DELIVERY order
// that waits for a staff call-back) and the DELIVERY service type.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Script from "next/script";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/format";
import { KioskApiError, kioskApi, type KioskMenuItem, type KioskOrderResult } from "@/lib/kiosk-api";
import { uuid } from "@/lib/uuid";
import { ONLINE_LOCALE_TAG, PHONE_RE, onlineText, type OnlineLang, type OnlineStringKey } from "./online-strings";

type Service = "TAKEAWAY" | "DELIVERY";

interface Line {
  key: string;
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  modifierIds: string[];
  modifierNames: string[];
}

type Step = "menu" | "checkout" | "done";
type SubmitState =
  | { status: "idle" }
  | { status: "pending" }
  | { status: "failed"; message: string; retryable: boolean };

// Many phone browsers ship no Uzbek currency data and print "UZS 35,000";
// write the sum ourselves so every guest sees "35 000 soʻm" / "35 000 сум".
function formatSum(amount: number, lang: OnlineLang): string {
  const digits = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(amount);
  return `${digits} ${lang === "ru" ? "сум" : "soʻm"}`;
}

const LANG_KEY = "online-order-lang";
const LANG_EVENT = "online-order-lang-change";

function readLang(): OnlineLang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === "ru" || v === "uz") return v;
  } catch {
    /* storage blocked */
  }
  return "uz";
}
function subscribeLang(cb: () => void) {
  window.addEventListener(LANG_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(LANG_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
// The remembered language lives in localStorage; reading it through an external
// store keeps the server render ("uz") and the first client render in step.
function useOnlineLang(): [OnlineLang, (l: OnlineLang) => void] {
  const lang = useSyncExternalStore(subscribeLang, readLang, () => "uz" as OnlineLang);
  const set = useCallback((l: OnlineLang) => {
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* storage blocked */
    }
    window.dispatchEvent(new Event(LANG_EVENT));
  }, []);
  return [lang, set];
}

export function OnlineOrderApp({ token }: { token: string }) {
  const [lang, switchLang] = useOnlineLang();
  const tr = useCallback(
    (key: OnlineStringKey, vars?: Record<string, string | number>) => onlineText(lang, key, vars),
    [lang],
  );

  const queryClient = useQueryClient();
  const menuQuery = useQuery({
    queryKey: ["online-menu", token],
    queryFn: () => kioskApi.menu(token),
    retry: false,
    staleTime: 30_000,
  });
  const menu = menuQuery.data;
  const fmt = useCallback(
    (n: number | string) =>
      menu?.currency?.toUpperCase() === "UZS"
        ? formatSum(Number(n), lang)
        : formatCurrency(n, menu?.currency, ONLINE_LOCALE_TAG[lang]),
    [menu?.currency, lang],
  );

  const [lines, setLines] = useState<Line[]>([]);
  const [picking, setPicking] = useState<KioskMenuItem | null>(null);
  const [step, setStep] = useState<Step>("menu");
  // null = the guest has not chosen yet: the first offered service applies.
  const [serviceChoice, setService] = useState<Service | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+998 ");
  const [address, setAddress] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [submit, setSubmit] = useState<SubmitState>({ status: "idle" });
  const [result, setResult] = useState<KioskOrderResult | null>(null);

  const services = useMemo(() => {
    const s: Service[] = [];
    if (menu?.services.takeaway) s.push("TAKEAWAY");
    if (menu?.services.delivery) s.push("DELIVERY");
    return s;
  }, [menu]);
  const service: Service | null = serviceChoice ?? services[0] ?? null;

  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const count = lines.reduce((n, l) => n + l.quantity, 0);

  // ---- basket -------------------------------------------------------------
  const addLine = (item: KioskMenuItem, modifierIds: string[], modifierNames: string[], extra: number) => {
    const key = `${item.id}:${[...modifierIds].sort().join(",")}`;
    setLines((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) return prev.map((l) => (l.key === key ? { ...l, quantity: Math.min(20, l.quantity + 1) } : l));
      return [
        ...prev,
        { key, menuItemId: item.id, name: item.name, unitPrice: Number(item.price) + extra, quantity: 1, modifierIds, modifierNames },
      ];
    });
    setRequestId(null); // a changed basket is a new order
    setSubmit({ status: "idle" });
  };
  const changeQty = (key: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
    setRequestId(null);
    setSubmit({ status: "idle" });
  };
  const tapItem = (item: KioskMenuItem) => {
    if (item.pausedUntil) return;
    if (item.modifierGroups.length > 0) setPicking(item);
    else addLine(item, [], [], 0);
  };

  // ---- checkout -----------------------------------------------------------
  const phoneOk = PHONE_RE.test(phone.trim());
  const formOk =
    service !== null && name.trim().length > 0 && phoneOk && (service !== "DELIVERY" || address.trim().length >= 5);

  const placeOrder = async () => {
    if (!service || !formOk || lines.length === 0 || submit.status === "pending") return;
    const id = requestId ?? uuid(); // a retry reuses the same key: never two orders
    setRequestId(id);
    setSubmit({ status: "pending" });
    try {
      const res = await kioskApi.order(token, {
        requestId: id,
        serviceType: service,
        contact: {
          name: name.trim(),
          phone: phone.trim(),
          ...(service === "DELIVERY" ? { address: address.trim() } : {}),
        },
        items: lines.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, modifierIds: l.modifierIds })),
      });
      setResult(res);
      setStep("done");
      setSubmit({ status: "idle" });
    } catch (err) {
      const e = err instanceof KioskApiError ? err : new KioskApiError("network", "");
      if (e.kind === "unavailable") {
        const gone = new Set(e.unavailableItemIds);
        setLines((prev) => prev.filter((l) => !gone.has(l.menuItemId)));
        setRequestId(null);
        setSubmit({ status: "failed", message: tr("errUnavailable"), retryable: false });
        void queryClient.invalidateQueries({ queryKey: ["online-menu", token] });
        setStep("menu");
      } else if (e.kind === "network") setSubmit({ status: "failed", message: tr("errNetwork"), retryable: true });
      else if (e.kind === "server") setSubmit({ status: "failed", message: tr("errServer"), retryable: true });
      else if (e.kind === "rate") setSubmit({ status: "failed", message: tr("errRate"), retryable: true });
      else setSubmit({ status: "failed", message: e.message || tr("errServer"), retryable: false });
    }
  };

  const startOver = () => {
    setLines([]);
    setResult(null);
    setRequestId(null);
    setSubmit({ status: "idle" });
    setStep("menu");
  };

  // ---- screens ------------------------------------------------------------
  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-3 backdrop-blur">
      <div className="min-w-0">
        <h1 className="truncate text-lg font-semibold">{menu?.restaurantName ?? tr("title")}</h1>
        {menu?.branchName && menu.branchName !== menu.restaurantName && (
          <p className="truncate text-xs text-muted-foreground">{menu.branchName}</p>
        )}
      </div>
      <div className="flex shrink-0 gap-1" role="group" aria-label="Language">
        {(["uz", "ru"] as OnlineLang[]).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => switchLang(l)}
            aria-pressed={lang === l}
            className={`rounded-md px-2.5 py-1 text-sm font-medium ${lang === l ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
          >
            {l === "uz" ? "Oʻz" : "Ру"}
          </button>
        ))}
      </div>
    </header>
  );

  if (menuQuery.isPending) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6 text-muted-foreground">{tr("loading")}</main>
    );
  }
  if (menuQuery.isError || !menu) {
    const notFound = (menuQuery.error as KioskApiError)?.kind === "notFound";
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{tr(notFound ? "notFound" : "unreachable")}</p>
        {!notFound && <Button onClick={() => menuQuery.refetch()}>{tr("retryLoad")}</Button>}
      </main>
    );
  }

  if (step === "done" && result) {
    return (
      <>
        <TelegramBridge />
        {header}
        <main className="mx-auto flex max-w-md flex-col gap-5 p-5 text-center">
          <h2 className="mt-6 text-2xl font-bold">{tr("doneTitle")}</h2>
          <div className="rounded-2xl border border-border bg-card p-6">
            <p className="text-sm text-muted-foreground">{tr("orderNumber")}</p>
            <p className="text-5xl font-bold tabular-nums">#{result.orderNumber}</p>
          </div>
          <p className="text-base">{result.pendingConfirmation ? tr("confirmByPhone") : tr("noConfirmNeeded")}</p>
          <ul className="divide-y divide-border rounded-xl border border-border text-left text-sm">
            {result.items.map((i, idx) => (
              <li key={idx} className="flex justify-between gap-3 px-3 py-2">
                <span>
                  {i.quantity} × {i.name}
                </span>
                <span className="tabular-nums">{fmt(i.lineTotal)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-3 px-3 py-2 font-semibold">
              <span>{tr("total")}</span>
              <span className="tabular-nums">{fmt(result.totalAmount)}</span>
            </li>
          </ul>
          <p className="text-sm text-muted-foreground">{tr("payOnReceipt")}</p>
          <Button variant="outline" onClick={startOver}>
            {tr("newOrder")}
          </Button>
        </main>
      </>
    );
  }

  if (step === "checkout") {
    return (
      <>
        <TelegramBridge />
        {header}
        <main className="mx-auto flex max-w-md flex-col gap-5 p-4 pb-32">
          <section>
            <h2 className="mb-2 text-sm font-medium text-muted-foreground">{tr("howToGet")}</h2>
            <div className="grid grid-cols-2 gap-2">
              {services.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setService(s)}
                  aria-pressed={service === s}
                  className={`rounded-xl border px-3 py-3 text-base font-medium ${service === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}
                >
                  {tr(s === "TAKEAWAY" ? "takeaway" : "delivery")}
                </button>
              ))}
            </div>
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">{tr("yourDetails")}</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="online-name">{tr("name")}</Label>
              <Input id="online-name" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="online-phone">{tr("phone")}</Label>
              <Input
                id="online-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                maxLength={20}
                onChange={(e) => setPhone(e.target.value)}
                aria-invalid={phone.trim().length > 5 && !phoneOk}
              />
              {phone.trim().length > 5 && !phoneOk && <p className="text-xs text-destructive">{tr("phoneInvalid")}</p>}
            </div>
            {service === "DELIVERY" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="online-address">{tr("address")}</Label>
                <textarea
                  id="online-address"
                  className="min-h-20 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={address}
                  maxLength={300}
                  placeholder={tr("addressHint")}
                  autoComplete="street-address"
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
            )}
          </section>
          <section>
            <h2 className="mb-2 text-sm font-medium text-muted-foreground">{tr("basket")}</h2>
            <BasketList lines={lines} fmt={fmt} onChange={changeQty} />
          </section>
          {submit.status === "failed" && (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
              {submit.message}
            </p>
          )}
        </main>
        <footer className="fixed inset-x-0 bottom-0 border-t border-border bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-md items-center gap-2">
            <Button variant="outline" onClick={() => setStep("menu")} disabled={submit.status === "pending"}>
              {tr("back")}
            </Button>
            <Button className="flex-1" size="lg" disabled={!formOk || lines.length === 0 || submit.status === "pending"} onClick={placeOrder}>
              {submit.status === "pending"
                ? tr("sending")
                : submit.status === "failed" && submit.retryable
                  ? tr("retry")
                  : `${tr("submit")} · ${fmt(subtotal)}`}
            </Button>
          </div>
        </footer>
      </>
    );
  }

  // step === "menu"
  const categories = menu.categories.filter((c) => c.items.length > 0);
  return (
    <>
      <TelegramBridge />
      {header}
      <main className="mx-auto max-w-md pb-28">
        {services.length === 0 ? (
          <p className="p-6 text-center text-muted-foreground">{tr("noServices")}</p>
        ) : categories.length === 0 ? (
          <p className="p-6 text-center text-muted-foreground">{tr("emptyMenu")}</p>
        ) : (
          <>
            <nav className="flex gap-2 overflow-x-auto px-4 py-3">
              {categories.map((c) => (
                <a key={c.id} href={`#cat-${c.id}`} className="shrink-0 rounded-full bg-muted px-3 py-1.5 text-sm">
                  {c.name}
                </a>
              ))}
            </nav>
            {categories.map((c) => (
              <section key={c.id} id={`cat-${c.id}`} className="px-4 pb-4">
                <h2 className="mb-2 text-base font-semibold">{c.name}</h2>
                <ul className="flex flex-col gap-2">
                  {c.items.map((item) => {
                    const inBasket = lines.filter((l) => l.menuItemId === item.id).reduce((n, l) => n + l.quantity, 0);
                    const paused = !!item.pausedUntil;
                    return (
                      <li key={item.id} className={`flex items-center gap-3 rounded-xl border border-border bg-card p-3 ${paused ? "opacity-50" : ""}`}>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{item.name}</p>
                          {item.description && <p className="line-clamp-2 text-xs text-muted-foreground">{item.description}</p>}
                          <p className="mt-1 text-sm tabular-nums">{fmt(item.price)}</p>
                        </div>
                        <Button size="sm" disabled={paused || services.length === 0} onClick={() => tapItem(item)} aria-label={`${tr("add")} ${item.name}`}>
                          {inBasket > 0 ? `+ (${inBasket})` : "+"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </>
        )}
        {submit.status === "failed" && (
          <p role="alert" className="mx-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
            {submit.message}
          </p>
        )}
      </main>
      {count > 0 && (
        <footer className="fixed inset-x-0 bottom-0 border-t border-border bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-md">
            <Button className="w-full justify-between" size="lg" onClick={() => setStep("checkout")}>
              <span>
                {tr("basket")} · {count} {tr("qty")}
              </span>
              <span className="tabular-nums">{fmt(subtotal)}</span>
            </Button>
          </div>
        </footer>
      )}
      {picking && (
        <ModifierSheet
          item={picking}
          tr={tr}
          fmt={fmt}
          onCancel={() => setPicking(null)}
          onAdd={(ids, names, extra) => {
            addLine(picking, ids, names, extra);
            setPicking(null);
          }}
        />
      )}
    </>
  );
}

function BasketList({
  lines,
  fmt,
  onChange,
}: {
  lines: Line[];
  fmt: (n: number) => string;
  onChange: (key: string, delta: number) => void;
}) {
  if (lines.length === 0) return <p className="text-sm text-muted-foreground">—</p>;
  return (
    <ul className="divide-y divide-border rounded-xl border border-border">
      {lines.map((l) => (
        <li key={l.key} className="flex items-center gap-3 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{l.name}</p>
            {l.modifierNames.length > 0 && <p className="truncate text-xs text-muted-foreground">{l.modifierNames.join(", ")}</p>}
            <p className="text-xs tabular-nums text-muted-foreground">{fmt(l.unitPrice * l.quantity)}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" aria-label="−" onClick={() => onChange(l.key, -1)}>
              −
            </Button>
            <span className="w-6 text-center tabular-nums">{l.quantity}</span>
            <Button variant="outline" size="sm" aria-label="+" disabled={l.quantity >= 20} onClick={() => onChange(l.key, +1)}>
              +
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

// Options for one dish (size, sauce, ...). Required groups and max counts
// mirror what the server enforces; defaults are pre-ticked.
function ModifierSheet({
  item,
  tr,
  fmt,
  onCancel,
  onAdd,
}: {
  item: KioskMenuItem;
  tr: (key: OnlineStringKey, vars?: Record<string, string | number>) => string;
  fmt: (n: number) => string;
  onCancel: () => void;
  onAdd: (ids: string[], names: string[], extra: number) => void;
}) {
  const groups = item.modifierGroups.map((g) => g.modifierGroup);
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(groups.flatMap((g) => g.modifiers.filter((m) => m.isDefault).map((m) => m.id))),
  );
  const toggle = (groupId: string, modifierId: string) => {
    const group = groups.find((g) => g.id === groupId)!;
    setChosen((prev) => {
      const next = new Set(prev);
      const single = group.maxSelect === 1;
      if (next.has(modifierId)) next.delete(modifierId);
      else {
        if (single) group.modifiers.forEach((m) => next.delete(m.id));
        const picked = group.modifiers.filter((m) => next.has(m.id)).length;
        if (!single && group.maxSelect > 0 && picked >= group.maxSelect) return prev;
        next.add(modifierId);
      }
      return next;
    });
  };
  const valid = groups.every((g) => {
    const picked = g.modifiers.filter((m) => chosen.has(m.id)).length;
    const min = g.isRequired ? Math.max(1, g.minSelect) : g.minSelect;
    return picked >= min && (g.maxSelect <= 0 || picked <= g.maxSelect);
  });
  const all = groups.flatMap((g) => g.modifiers).filter((m) => chosen.has(m.id));
  const extra = all.reduce((s, m) => s + Number(m.priceAdjustment), 0);

  return (
    <div className="fixed inset-0 z-20 flex items-end bg-black/50" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold">{item.name}</h2>
        {groups.map((g) => {
          const min = g.isRequired ? Math.max(1, g.minSelect) : g.minSelect;
          return (
            <fieldset key={g.id} className="mt-4">
              <legend className="text-sm font-medium">
                {g.name}{" "}
                <span className="text-xs text-muted-foreground">
                  {min > 0 ? `(${tr("required")})` : g.maxSelect > 1 ? `(${tr("chooseUpTo", { n: g.maxSelect })})` : ""}
                </span>
              </legend>
              <ul className="mt-2 flex flex-col gap-1">
                {g.modifiers.map((m) => (
                  <li key={m.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2">
                      <input
                        type={g.maxSelect === 1 ? "radio" : "checkbox"}
                        name={`g-${g.id}`}
                        checked={chosen.has(m.id)}
                        onChange={() => toggle(g.id, m.id)}
                        onClick={() => g.maxSelect === 1 && chosen.has(m.id) && toggle(g.id, m.id)}
                      />
                      <span className="flex-1">{m.name}</span>
                      {Number(m.priceAdjustment) !== 0 && (
                        <span className="text-sm tabular-nums text-muted-foreground">+{fmt(Number(m.priceAdjustment))}</span>
                      )}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          );
        })}
        <div className="mt-5 flex gap-2">
          <Button variant="outline" onClick={onCancel}>
            {tr("cancel")}
          </Button>
          <Button
            className="flex-1"
            disabled={!valid}
            onClick={() =>
              onAdd(
                all.map((m) => m.id),
                all.map((m) => m.name),
                extra,
              )
            }
          >
            {tr("add")} · {fmt(Number(item.price) + extra)}
          </Button>
        </div>
      </div>
    </div>
  );
}

// Inside Telegram the page runs as a Web App: tell Telegram it is ready and ask
// for full height. A no-op in an ordinary browser.
function TelegramBridge() {
  return (
    <Script
      src="https://telegram.org/js/telegram-web-app.js"
      strategy="afterInteractive"
      onLoad={() => {
        const tg = (window as unknown as { Telegram?: { WebApp?: { ready: () => void; expand: () => void } } }).Telegram?.WebApp;
        tg?.ready();
        tg?.expand();
      }}
    />
  );
}

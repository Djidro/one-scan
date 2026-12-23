import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSession, useWorkspace } from "./session";
import { money } from "@/lib/loyalty";
import { shiftSummary } from "@/lib/staff";
import {
  getWaiterLang, getWaiterTheme, saveWaiterPrefs, waiterLabel,
  type WaiterLang, type WaiterTheme,
} from "@/lib/waiter-prefs";

export function WaiterSettings() {
  const { user, waiterDevice } = useSession();
  const workspace = useWorkspace();
  const data = workspace.data;
  const [lang, setLang] = useState<WaiterLang>(() => getWaiterLang());
  const [theme, setTheme] = useState<WaiterTheme>(() => getWaiterTheme());
  const [sound, setSound] = useState(
    () => typeof localStorage === "undefined" || localStorage.getItem("one-scan-order-sound") !== "off",
  );
  // Name/phone are device-only and keyed by account, so the next waiter
  // on a shared tablet never sees the previous waiter's details.
  const nameKey = `stampflow-waiter-name:${user?.id ?? waiterDevice?.restaurantId ?? "anon"}`;
  const phoneKey = `stampflow-waiter-phone:${user?.id ?? waiterDevice?.restaurantId ?? "anon"}`;
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  useEffect(() => {
    setName(localStorage.getItem(nameKey) ?? "");
    setPhone(localStorage.getItem(phoneKey) ?? "");
  }, [nameKey, phoneKey]);
  useEffect(() => { saveWaiterPrefs(lang, theme); }, [lang, theme]);
  const t = (k: string) => waiterLabel(k, lang);
  const openShift = data?.shifts.find((s) => !s.closed_at);
  const summary = openShift && data ? shiftSummary(data.orders, openShift.id, Number(openShift.opening_cash), data.refunds) : null;
  const currency = data?.restaurant.currency ?? "OMR";
  return (
    <div className="setting-layout">
      <section className="settings-section">
        <h2>{t("language")}</h2>
        <div className="flex gap-2">
          <Button variant={lang === "en" ? "default" : "outline"} onClick={() => setLang("en")}>English</Button>
          <Button variant={lang === "ar" ? "default" : "outline"} onClick={() => setLang("ar")}>العربية</Button>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("theme")}</h2>
        <div className="flex gap-2">
          <Button variant={theme === "dark" ? "default" : "outline"} onClick={() => setTheme("dark")}>{t("dark")}</Button>
          <Button variant={theme === "light" ? "default" : "outline"} onClick={() => setTheme("light")}>{t("light")}</Button>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("orderSound")}</h2>
        <div className="flex gap-2">
          <Button variant={sound ? "default" : "outline"} onClick={() => { setSound(true); localStorage.setItem("one-scan-order-sound", "on"); window.dispatchEvent(new Event("stampflow-prefs")); }}>{t("on")}</Button>
          <Button variant={!sound ? "default" : "outline"} onClick={() => { setSound(false); localStorage.setItem("one-scan-order-sound", "off"); window.dispatchEvent(new Event("stampflow-prefs")); }}>{t("off")}</Button>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("myProfile")}</h2>
        <div className="form-grid">
          <label>{lang === "ar" ? "الاسم" : "My name"}
            <input value={name} maxLength={100} placeholder={waiterDevice?.name ?? String(user?.user_metadata["full_name"] ?? "")}
              onChange={(e) => { setName(e.target.value); localStorage.setItem(nameKey, e.target.value); }} />
          </label>
          <label>{lang === "ar" ? "الهاتف" : "My phone"}
            <input value={phone} maxLength={30} inputMode="tel"
              onChange={(e) => { setPhone(e.target.value); localStorage.setItem(phoneKey, e.target.value); }} />
          </label>
          <p className="muted-copy">{waiterDevice && !user ? `${waiterDevice.name} · ${waiterDevice.restaurantName}` : user?.email}</p>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("myShift")}</h2>
        {openShift && summary ? (
          <div className="account-stats">
            <span>{summary.orderCount}<small>{t("ordersCount")}</small></span>
            <span>{money(summary.totalSales, currency)}<small>{t("salesTotal")}</small></span>
            <span>{money(summary.cashSales, currency)}<small>{t("cash")}</small></span>
            <span>{money(summary.cardSales, currency)}<small>{t("card")}</small></span>
          </div>
        ) : <p className="muted-copy">{t("noOpenShift")}</p>}
        {openShift && <p className="muted-copy">{t("openSince")} {new Date(openShift.opened_at).toLocaleString()}</p>}
      </section>
    </div>
  );
}

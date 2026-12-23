export type WaiterLang = "en" | "ar";
export type WaiterTheme = "dark" | "light";

export const WAITER_LABELS: Record<string, { en: string; ar: string }> = {
  sales: { en: "Sales (POS)", ar: "المبيعات" },
  shifts: { en: "Shifts", ar: "الورديات" },
  menu: { en: "Menu Management", ar: "القائمة" },
  orders: { en: "Orders", ar: "الطلبات" },
  receipts: { en: "Receipts", ar: "الإيصالات" },
  reports: { en: "Reports", ar: "التقارير" },
  settings: { en: "Settings", ar: "الإعدادات" },
  settingsSubtitle: {
    en: "Language, theme, sound and your shift.",
    ar: "اللغة والمظهر والصوت وورديتك.",
  },
  workspace: { en: "WORKSPACE", ar: "مساحة العمل" },
  waiter: { en: "Waiter", ar: "نادل" },
  waiterWorkspace: { en: "Waiter workspace", ar: "مساحة النادل" },
  customerView: { en: "Customer view", ar: "عرض العميل" },
  notifications: { en: "Notifications", ar: "الإشعارات" },
  signOut: { en: "Sign out", ar: "تسجيل الخروج" },
  language: { en: "Language", ar: "اللغة" },
  theme: { en: "Theme", ar: "المظهر" },
  dark: { en: "Dark", ar: "داكن" },
  light: { en: "Light", ar: "فاتح" },
  orderSound: { en: "Order sound", ar: "صوت الطلبات" },
  on: { en: "On", ar: "تشغيل" },
  off: { en: "Off", ar: "إيقاف" },
  myProfile: { en: "My profile", ar: "ملفي" },
  myShift: { en: "My shift", ar: "ورديتي" },
  noOpenShift: { en: "No open shift", ar: "لا توجد وردية مفتوحة" },
  openSince: { en: "Open since", ar: "مفتوحة منذ" },
  ordersCount: { en: "Orders", ar: "الطلبات" },
  salesTotal: { en: "Sales", ar: "المبيعات" },
  cash: { en: "Cash", ar: "نقدي" },
  card: { en: "Card", ar: "بطاقة" },
};

export function waiterLabel(key: string, lang: WaiterLang): string {
  return WAITER_LABELS[key]?.[lang] ?? key;
}

export function getWaiterLang(): WaiterLang {
  if (typeof localStorage === "undefined") return "en";
  return localStorage.getItem("stampflow-waiter-lang") === "ar" ? "ar" : "en";
}
export function getWaiterTheme(): WaiterTheme {
  if (typeof localStorage === "undefined") return "dark";
  return localStorage.getItem("stampflow-theme") === "light" ? "light" : "dark";
}
export function applyWaiterPrefs(lang: WaiterLang, theme: WaiterTheme) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.documentElement.dataset["theme"] = theme;
}
export function saveWaiterPrefs(lang: WaiterLang, theme: WaiterTheme) {
  localStorage.setItem("stampflow-waiter-lang", lang);
  localStorage.setItem("stampflow-theme", theme);
  applyWaiterPrefs(lang, theme);
  window.dispatchEvent(new Event("stampflow-prefs"));
}

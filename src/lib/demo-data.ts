// One in-memory sample workspace for the demo (Bella Casa). Never written anywhere.
import type { Workspace } from "@/lib/platform.functions";
import { DEMO_ID, demoCustomers, demoOrders, demoPublicRestaurant } from "./loyalty";
import { shiftSummary } from "./staff";

const now = Date.now();
const ago = (days: number, minutes = 0) => new Date(now - days * 86400000 - minutes * 60000).toISOString();
const later = (days: number, minutes = 0) => ago(-days, -minutes);

const { restaurant, products } = demoPublicRestaurant();
const item = (name: string, quantity = 1) => ({ name, quantity, price: products.find((p) => p.name === name)!.price });
const who = (id: string) => demoCustomers.find((c) => c.id === id)!.full_name;

function order(number: number, user: string, items: ReturnType<typeof item>[], shift: string, days: number, minutes: number,
  payment: "cash" | "card", status = "Completed", discount = 0) {
  return {
    id: `demo-order-${number}`, number, restaurant_id: DEMO_ID, user_id: user, customer_name: who(user), items,
    table_number: `Table 0${(number % 8) + 1}`, discount, status, shift_id: shift, payment_method: payment,
    total: items.reduce((n, i) => n + i.price * i.quantity, 0) - discount,
    created_at: ago(days, minutes), completed_at: status === "Completed" ? ago(days, minutes - 15) : null,
    prep_minutes: null as number | null, accepted_at: null as string | null, ready_at: null as string | null,
    accepted_by: null, reward_id: null, cancel_reason: null as string | null,
  };
}
// #842-#840 share items with loyalty.ts so every screen shows the same order.
const [o842, o841, o840] = demoOrders.map((o, i) => ({
  ...order(o.number, o.user_id, o.items.map((x) => item(x.name, x.quantity)), "demo-shift-3", 0, 12 + i * 25, i === 2 ? "cash" : "card", o.status, o.discount),
  table_number: o.table_number,
}));
Object.assign(o842!, { prep_minutes: 15, accepted_at: ago(0, 5), ready_at: later(0, 10) });

const orders = [
  o842!, o841!, o840!,
  order(839, "2", [item("Spanish Latte", 2), item("Croissant", 2)], "demo-shift-3", 0, 90, "cash", "Pending"),
  order(838, "4", [item("Margherita Pizza", 2), item("San Pellegrino", 2)], "demo-shift-3", 0, 120, "card"),
  order(837, "1", [item("V60 Pour Over", 2), item("Tiramisu")], "demo-shift-3", 0, 160, "cash"),
  order(836, "3", [item("Truffle Tagliatelle", 2)], "demo-shift-2", 1, 60, "card"),
  order(835, "5", [item("Margherita Pizza", 3), item("Tiramisu", 2)], "demo-shift-2", 1, 120, "cash"),
  order(834, "2", [item("Croissant", 3), item("Spanish Latte", 2)], "demo-shift-2", 1, 200, "cash"),
  { ...order(833, "4", [item("Burrata & Heirloom Tomato")], "demo-shift-2", 1, 230, "cash", "Cancelled"), cancel_reason: "Item unavailable" },
  order(832, "1", [item("Margherita Pizza"), item("Truffle Tagliatelle")], "demo-shift-1", 2, 90, "card"),
  order(831, "3", [item("Burrata & Heirloom Tomato", 2), item("San Pellegrino", 2)], "demo-shift-1", 2, 150, "cash"),
];

const refunds = [
  { id: "demo-refund-1", order_id: "demo-order-834", shift_id: "demo-shift-2", created_by: "demo-owner", amount: 4, payment_method: "cash", reason: "One croissant was not served", created_at: ago(1, 150), restaurant_id: DEMO_ID },
];

function shift(n: number, days: number, variance: number | null, notes = "") {
  const id = `demo-shift-${n}`;
  const s = shiftSummary(orders, id, 100, refunds);
  const closed = variance !== null;
  return {
    id, restaurant_id: DEMO_ID, user_id: "demo-owner", staff_id: null, status: closed ? "closed" : "open",
    opened_at: ago(days, 420), closed_at: closed ? ago(days, 10) : null, opening_cash: 100,
    expected_total: closed ? s.expectedCash : null, closing_cash: closed ? s.expectedCash + variance : null,
    order_count: s.orderCount, notes,
  };
}

const person = (id: string) => ({ user_id: id, restaurant_id: DEMO_ID });
const reward = (id: string, user: string, title: string, code: string, expires: string, redeemed: string | null) => ({
  id, ...person(user), title, code, expires_at: expires, redeemed_at: redeemed, created_at: ago(10),
  description: "Show this code to restaurant staff.", offer_type: "free_product", kind: "welcome",
});
const qr = (id: string, name: string, kind: string, table_label: string, scans: number) => ({
  id, name, kind, table_label, scans, active: true, restaurant_id: DEMO_ID, created_at: ago(40),
});
const campaign = (id: string, name: string, status: string, segment: string, message: string) => ({
  id, name, status, segment, message, channel: "Internal", scheduled_at: null, restaurant_id: DEMO_ID, created_at: ago(8),
});
const workflow = (id: string, name: string, trigger_name: string, delay_days: number, message: string) => ({
  id, name, trigger_name, delay_days, message, active: true, channel: "Internal", restaurant_id: DEMO_ID, created_at: ago(30),
});
const message = (id: string, user: string, text: string, status: string, days: number) => ({
  id, ...person(user), message: text, status, channel: "Internal", created_at: ago(days), due_at: ago(days), campaign_id: "demo-campaign",
});
const messages = [
  message("demo-msg-1", "1", "We saved you a seat.", "Delivered in-app", 2),
  message("demo-msg-2", "3", "We would love to welcome you back!", "Delivered in-app", 1),
  message("demo-msg-3", "4", "Your reward expires soon.", "Not sent", 1),
];

export const demoWorkspace = {
  role: "owner",
  restaurant: {
    ...restaurant, address: "12 Harbour Street", timezone: "UTC", birthday_title: "Happy birthday", birthday_enabled: true,
    referral_title: "Bring a friend", friend_title: "Welcome, friend",
  },
  restaurants: [{ id: DEMO_ID, name: restaurant.name }],
  products,
  orders,
  refunds,
  shifts: [shift(3, 0, null), shift(2, 1, -1, "One dollar short"), shift(1, 2, 0)],
  staff: [
    { id: "demo-staff-1", display_name: "Ahmed", email: null, user_id: null },
    { id: "demo-staff-2", display_name: "Maria", email: null, user_id: null },
  ],
  waiterDevices: [
    { id: "demo-device-1", staff_id: "demo-staff-1", kind: "device", device_label: "Counter tablet", created_at: ago(12), expires_at: later(300), revoked_at: null, used_at: null, last_seen_at: ago(0, 4) },
  ],
  customers: demoCustomers.map((c) => ({ ...c, ...person(c.id) })),
  qr: [
    qr("demo-qr-1", "Main restaurant", "Restaurant", "Collection", 2410),
    qr("demo-qr-2", "Table 04", "Table", "Table 04", 1122),
    qr("demo-qr-3", "Table 07", "Table", "Table 07", 730),
    qr("demo-qr-4", "Window poster", "Campaign", "Collection", 300),
  ],
  rewards: [
    reward("demo-reward-1", "1", "Welcome appetizer", "BC-WELCOME", later(20), null),
    reward("demo-reward-2", "3", "Free coffee", "BC-COFFEE", later(9), ago(1)),
    reward("demo-reward-3", "4", "Birthday dessert", "BC-CAKE", ago(3), null),
  ],
  campaigns: [
    campaign("demo-campaign", "A warm welcome back", "Sent", "Returning customers", "We saved you a seat. Visit Bella Casa this week!"),
    campaign("demo-campaign-2", "Weekend brunch", "Draft", "All customers", "Fresh croissants and V60 all weekend."),
  ],
  workflows: [
    workflow("demo-flow-1", "Welcome follow-up", "Registration", 2, "We would love to welcome you back!"),
    workflow("demo-flow-2", "Reward reminder", "Reward expiry", 0, "Your reward expires soon."),
  ],
  jobs: messages,
  logs: messages,
  feedback: [
    { id: "demo-fb-1", ...person("1"), rating: 5, comment: "A lovely evening. The pizza was excellent!", order_id: "demo-order-832", created_at: ago(2) },
    { id: "demo-fb-2", ...person("5"), rating: 5, comment: "Best tiramisu in town.", order_id: "demo-order-835", created_at: ago(1) },
    { id: "demo-fb-3", ...person("3"), rating: 4, comment: "Great food, a short wait at lunch.", order_id: "demo-order-836", created_at: ago(1) },
  ],
  conversions: [],
  referrals: [],
  audit: [],
  inviteLinks: [],
  scans: [],
} as unknown as NonNullable<Workspace>;

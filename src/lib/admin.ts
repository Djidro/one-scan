// Platform owner (StampFlow admin). Visibility check only on the client;
// the server function and the database RPC both re-check the verified
// email claim before returning any platform data.
export const PLATFORM_ADMIN_EMAIL = 'nadjibharera@gmail.com';
export function isPlatformAdmin(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase() === PLATFORM_ADMIN_EMAIL;
}
export interface AdminNotification {
  id: string;
  kind: 'signup' | 'cafe_created';
  title: string;
  detail: string;
  actor_email: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  created_at: string;
  read_at: string | null;
}
export interface AdminCafe {
  id: string;
  name: string;
  slug: string;
  currency: string;
  created_at: string;
  owner_email: string;
}
export interface AdminAlerts {
  notifications: AdminNotification[];
  cafes: AdminCafe[];
  unread: number;
}
export type SupportMessageStatus = 'new' | 'read' | 'replied' | 'closed';
export interface SupportMessage {
  id: string;
  name: string;
  email: string;
  cafe: string;
  message: string;
  status: SupportMessageStatus;
  created_at: string;
}
export interface SupportInbox {
  messages: SupportMessage[];
  unread: number;
}

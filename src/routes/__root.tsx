import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportError } from "../lib/error-reporting";
import { SessionProvider } from "@/components/platform/session";
import { Toaster } from "@/components/ui/sonner";
import { PwaWakeLock } from "@/components/platform/pwa-wake-lock";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

async function hardReload() {
  try {
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    if ("serviceWorker" in navigator)
      await Promise.all((await navigator.serviceWorker.getRegistrations()).map((r) => r.unregister()));
  } catch {}
  window.location.reload();
}
function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  useEffect(() => {
    reportError(error, { boundary: "tanstack_root_error_component" });
    // Stale PWA cache after a deploy: old HTML asks for a JS chunk that no
    // longer exists. Clear caches once and reload instead of stranding user.
    const msg = String((error as Error)?.message ?? error);
    if (/chunk|dynamically imported|module script|failed to fetch/i.test(msg) && navigator.onLine) {
      const key = "sf-chunk-reload";
      if (!sessionStorage.getItem(key)) { sessionStorage.setItem(key, "1"); void hardReload(); }
    }
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => { sessionStorage.removeItem("sf-chunk-reload"); void hardReload(); }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" },
      { title: "StampFlow — QR Menu & Café System" },
      { name: "description", content: "StampFlow is a QR menu and café system: QR table ordering, waiter POS and shifts, order countdown, receipts, reports and AI menu help for cafés." },{name:"robots",content:"index,follow"},
      { name: "author", content: "StampFlow" },
      {property:"og:site_name",content:"StampFlow"},{ property: "og:title", content: "StampFlow — QR Menu & Café System" },
      { property: "og:description", content: "QR menu and table ordering, waiter POS and shifts, order countdown, receipts, reports and AI menu help for cafés." },{property:"og:url",content:"https://stampflow.net/"},{property:"og:image",content:"https://stampflow.net/icons/icon.svg"},
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },{name:"twitter:title",content:"StampFlow — QR Menu & Café System"},{name:"twitter:description",content:"QR menu and table ordering, waiter POS and shifts, order countdown, receipts, reports and AI menu help for cafés."},{name:"twitter:image",content:"https://stampflow.net/icons/icon.svg"},{name:"theme-color",content:"#0b0618"},{name:"mobile-web-app-capable",content:"yes"},{name:"apple-mobile-web-app-capable",content:"yes"},{name:"apple-mobile-web-app-status-bar-style",content:"black-translucent"},{name:"apple-mobile-web-app-title",content:"StampFlow"},
    ],
    links: [{rel:"canonical",href:"https://stampflow.net/"},
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },{rel:"manifest",href:"/manifest.webmanifest"},{rel:"apple-touch-icon",href:"/icons/icon.svg"},
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;650;700;800&display=swap" },
    ],
    scripts:[{type:"application/ld+json",children:JSON.stringify({"@context":"https://schema.org","@graph":[{"@type":"WebSite",name:"StampFlow",url:"https://stampflow.net/"},{"@type":"SoftwareApplication",name:"StampFlow",url:"https://stampflow.net/",applicationCategory:"BusinessApplication",operatingSystem:"Web",description:"QR menu and café system: QR table ordering, waiter POS and shifts, order countdown, receipts, reports and AI menu help for cafés.",featureList:["QR menu and table ordering","Waiter POS and shifts","Order countdown","Receipts and reports","AI menu help"]}]})}],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <PwaWakeLock/><SessionProvider><Outlet /><Toaster position="top-center" /></SessionProvider>
    </QueryClientProvider>
  );
}

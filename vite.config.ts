// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const scheduledNotificationsNitroPlugin = {
  name: "bloom:cloudflare-scheduled-notifications",
  nitro: {
    setup(nitro: { options: { plugins: string[] } }) {
      nitro.options.plugins = nitro.options.plugins || [];
      nitro.options.plugins.push(
        fileURLToPath(
          new URL("./src/lib/notifications/cloudflare-scheduled-plugin.server.ts", import.meta.url),
        ).replace(/\\/g, "/"),
      );
    },
  },
};

export default defineConfig({
  plugins: [scheduledNotificationsNitroPlugin],
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});

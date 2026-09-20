import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getSessionState } from "@/lib/session";
import { AmbientBloomContainer } from "@/components/ambient-bloom";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const state = await getSessionState();
    // A network failure is not a sign-out: keep the user where they are.
    if (state.status === "unauthenticated") {
      throw redirect({ to: "/sign-in", search: { redirect: location.href } });
    }
    return { userId: state.status === "authenticated" ? state.userId : null };
  },
  component: () => (
    <>
      <Outlet />
      <AmbientBloomContainer />
    </>
  ),
});

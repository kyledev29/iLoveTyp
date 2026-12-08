import { useRoute } from "./router";
import { useEffect } from "react";
import { useIsMobile, useSettings } from "./storage/settings";
import { startOfflineDownload } from "./offline/assets";
import Setup from "./pages/Setup";
import Dashboard from "./pages/Dashboard";
import Editor from "./pages/Editor";

export default function App() {
  const { setupDone } = useSettings();
  const route = useRoute();
  const mobile = useIsMobile();
  // Returning users: finish or update the offline files quietly in the background.
  useEffect(() => { if (setupDone) void startOfflineDownload(); }, [setupDone]);
  useEffect(() => { document.documentElement.dataset.layout = mobile ? "mobile" : "desktop"; }, [mobile]);

  // First visit: always show the setup wizard until it is completed.
  if (!setupDone) return <Setup />;

  const m = route.match(/^\/project\/([\w-]+)$/);
  if (m) return <Editor key={m[1]} id={m[1]} />;
  return <Dashboard />;
}

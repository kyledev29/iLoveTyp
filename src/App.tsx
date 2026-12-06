import { useRoute } from "./router";
import { useSettings } from "./storage/settings";
import Setup from "./pages/Setup";
import Dashboard from "./pages/Dashboard";
import EditorStub from "./pages/EditorStub";

export default function App() {
  const { setupDone } = useSettings();
  const route = useRoute();

  // First visit: always show the setup wizard until it is completed.
  if (!setupDone) return <Setup />;

  const m = route.match(/^\/project\/([\w-]+)$/);
  if (m) return <EditorStub id={m[1]} />;
  return <Dashboard />;
}

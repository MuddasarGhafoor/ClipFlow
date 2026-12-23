import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";

import { Sidebar, Toasts, useSwitchChannel } from "./components/AppShell";
import { Button, Input } from "./components/ui";
import { api, errorMessage } from "./lib/api";
import { useApp } from "./lib/app-context";
import CalendarPage from "./pages/CalendarPage";
import Channels from "./pages/Channels";
import Home from "./pages/Home";
import Reports from "./pages/Reports";
import LibraryPage from "./pages/LibraryPage";
import SettingsPage from "./pages/SettingsPage";
import UploadPage from "./pages/UploadPage";

function LockScreen() {
  const { unlock, notify } = useApp();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const switchChannel = useSwitchChannel();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (await api.verifyPassword(password)) {
        setPassword("");
        unlock();
      } else {
        notify("Incorrect password", "error");
      }
    } catch (err) {
      notify(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center bg-bg">
      <form
        onSubmit={submit}
        className="w-80 rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]"
      >
        <div
          className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg text-accent-fg"
          style={{ background: "var(--accent)" }}
        >
          <Lock size={20} />
        </div>
        <h1 className="text-center text-[15px] font-semibold">ClipFlow is locked</h1>
        <p className="mt-1 text-center text-[12px] text-fg-muted">
          Enter your password to continue.
        </p>
        <Input
          autoFocus
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          className="mt-4"
        />
        <Button type="submit" variant="primary" disabled={busy} className="mt-3 w-full justify-center">
          Unlock
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={switchChannel}
          className="mt-1.5 w-full justify-center"
        >
          Switch channel
        </Button>
      </form>
    </div>
  );
}

/**
 * Content, phases, series, playlists and templates used to be top-level pages
 * and are now Library tabs. Old links keep working — including their query
 * string, which is what carries `?playlist=`, `?series=` and `?open=`.
 */
function ToLibraryTab({ tab }: { tab: string }) {
  const { search } = useLocation();
  return <Navigate to={{ pathname: `/library/${tab}`, search }} replace />;
}

export default function App() {
  const { ready, locked } = useApp();
  const navigate = useNavigate();

  /**
   * Nothing can load until a channel is open — every command needs a database.
   * The last channel used is reopened by the backend on launch, so the picker
   * only appears when there is a real choice to make.
   */
  const { data: channel, isPending } = useQuery({
    queryKey: ["channel", "current"],
    queryFn: api.currentChannel,
    staleTime: Infinity,
  });

  // Keep phase statuses honest and take a daily backup, once inside a channel.
  useEffect(() => {
    if (!channel) return;
    api.syncPhaseStatuses().catch(() => undefined);
    api.autoBackup().catch(() => undefined);
  }, [channel]);

  if (isPending) {
    return <div className="h-full bg-bg" />;
  }

  if (!channel) {
    return (
      <>
        <Channels onOpened={() => navigate("/")} />
        <Toasts />
      </>
    );
  }

  // Until the settings say whether there is a password, show nothing.
  if (!ready) {
    return <div className="h-full bg-bg" />;
  }

  if (locked) {
    return (
      <>
        <LockScreen />
        <Toasts />
      </>
    );
  }

  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/upload" element={<UploadPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/library" element={<ToLibraryTab tab="content" />} />
          <Route path="/library/:tab" element={<LibraryPage />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/settings" element={<SettingsPage />} />

          {/* Former top-level pages. */}
          <Route path="/content" element={<ToLibraryTab tab="content" />} />
          <Route path="/phases" element={<ToLibraryTab tab="phases" />} />
          <Route path="/series" element={<ToLibraryTab tab="series" />} />
          <Route path="/playlists" element={<ToLibraryTab tab="playlists" />} />
          <Route path="/templates" element={<ToLibraryTab tab="templates" />} />
        </Routes>
      </main>
      <Toasts />
    </div>
  );
}

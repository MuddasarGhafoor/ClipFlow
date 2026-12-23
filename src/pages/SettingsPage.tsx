import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  DatabaseBackup,
  FolderOpen,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { TopBar } from "../components/AppShell";
import {
  Button,
  Card,
  ColorPicker,
  ConfirmDialog,
  Input,
  Loading,
  Segmented,
  Select,
  Toggle,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { BackupFile, ContentStatus } from "../lib/types";
import {
  ACCENTS,
  STATUS_META,
  STATUS_ORDER,
  formatDateTime,
} from "../lib/utils";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <div className="border-b border-border px-4 py-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-fg-muted">
          {title}
        </h2>
      </div>
      <div className="px-4">{children}</div>
    </Card>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-border py-2.5 last:border-0">
      <div className="min-w-0">
        <p className="text-[13px]">{label}</p>
        {hint && <p className="mt-0.5 break-all text-[11px] text-fg-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  const { settings, setSetting, notify, refreshSettings } = useApp();
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmRestore, setConfirmRestore] = useState<BackupFile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<BackupFile | null>(null);

  const { data: dbPath } = useQuery({ queryKey: ["db-path"], queryFn: api.databasePath });
  const { data: backups, isLoading: backupsLoading } = useQuery({
    queryKey: ["backups"],
    queryFn: api.listBackups,
  });

  const refreshBackups = () => queryClient.invalidateQueries({ queryKey: ["backups"] });

  const createBackup = useMutation({
    mutationFn: () => api.createBackup("manual"),
    onSuccess: (file) => {
      refreshBackups();
      notify(`Backup created — ${file.name}`, "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const restore = useMutation({
    mutationFn: (path: string) => api.restoreBackup(path),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setConfirmRestore(null);
      notify("Database restored", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const deleteBackup = useMutation({
    mutationFn: (path: string) => api.deleteBackup(path),
    onSuccess: () => {
      refreshBackups();
      setConfirmDelete(null);
      notify("Backup deleted", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const changePassword = useMutation({
    mutationFn: () => api.setPassword(newPassword, currentPassword || undefined),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      refreshSettings();
      notify(newPassword ? "Password updated" : "Password removed", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  /** Restore from any .db on disk, not only the ones in the backup folder. */
  async function restoreFromFile() {
    try {
      const picked = await openDialog({
        multiple: false,
        filters: [{ name: "ClipFlow backup", extensions: ["db"] }],
      });
      if (typeof picked === "string") {
        setConfirmRestore({
          name: picked.split(/[\\/]/).pop() ?? picked,
          path: picked,
          sizeBytes: 0,
          createdAt: "",
        });
      }
    } catch (err) {
      notify(errorMessage(err), "error");
    }
  }

  async function pickBackupFolder() {
    try {
      const dir = await openDialog({ directory: true, multiple: false });
      if (typeof dir === "string") {
        await setSetting("backup_dir", dir);
        refreshBackups();
        notify("Backup folder updated", "success");
      }
    } catch (err) {
      notify(errorMessage(err), "error");
    }
  }

  const autoOn = settings.auto_backup_enabled === "true";

  return (
    <>
      <TopBar title="Settings" />
      <div className="flex-1 overflow-y-auto p-4">
        <div className="flex flex-col gap-3">
          <Section title="Appearance">
            <Row label="Theme">
              <Segmented
                value={settings.theme === "dark" ? "dark" : "light"}
                onChange={(v) => setSetting("theme", v)}
                options={[
                  { value: "light", label: <><Sun size={13} /> Light</> },
                  { value: "dark", label: <><Moon size={13} /> Dark</> },
                ]}
              />
            </Row>
            <Row label="Accent">
              <ColorPicker
                colors={ACCENTS}
                value={settings.accent}
                onChange={(name) => setSetting("accent", name)}
              />
            </Row>
            <Row label="Row height">
              <Segmented
                value={settings.density === "compact" ? "compact" : "comfortable"}
                onChange={(v) => setSetting("density", v)}
                options={[
                  { value: "comfortable", label: "Comfortable" },
                  { value: "compact", label: "Compact" },
                ]}
              />
            </Row>
          </Section>

          <Section title="New content defaults">
            <Row label="Type">
              <Segmented
                value={settings.default_content_type === "video" ? "video" : "short"}
                onChange={(v) => setSetting("default_content_type", v)}
                options={[
                  { value: "short", label: "Short" },
                  { value: "video", label: "Video" },
                ]}
              />
            </Row>
            <Row label="Status" hint="What a new item starts as">
              <Select
                value={
                  STATUS_ORDER.includes(settings.default_status as ContentStatus)
                    ? settings.default_status
                    : "pending"
                }
                onChange={(e) => setSetting("default_status", e.target.value)}
                className="w-36"
              >
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label}
                  </option>
                ))}
              </Select>
            </Row>
          </Section>

          {/* Everything to do with the database lives here — nothing hidden. */}
          <Section title="Backups">
            <Row label="Back up automatically" hint="Runs when the app starts">
              <Toggle
                checked={autoOn}
                onChange={(v) => setSetting("auto_backup_enabled", String(v))}
              />
            </Row>
            <Row label="How often">
              <Select
                value={settings.auto_backup_every_days ?? "1"}
                onChange={(e) => setSetting("auto_backup_every_days", e.target.value)}
                className="w-40"
                disabled={!autoOn}
              >
                <option value="1">Every day</option>
                <option value="2">Every 2 days</option>
                <option value="3">Every 3 days</option>
                <option value="7">Every week</option>
                <option value="14">Every 2 weeks</option>
                <option value="30">Every month</option>
              </Select>
            </Row>
            <Row label="Backups to keep" hint="Older ones are removed automatically">
              <Input
                type="number"
                min={1}
                value={settings.auto_backup_keep ?? "10"}
                onChange={(e) => setSetting("auto_backup_keep", e.target.value)}
                className="h-8 w-20"
              />
            </Row>
            <Row
              label="Backup folder"
              hint={settings.backup_dir || "A “backups” folder beside the database"}
            >
              <div className="flex gap-1.5">
                {settings.backup_dir ? (
                  <Button
                    size="sm"
                    onClick={async () => {
                      await setSetting("backup_dir", "");
                      refreshBackups();
                    }}
                  >
                    Reset
                  </Button>
                ) : null}
                <Button size="sm" onClick={pickBackupFolder}>
                  <FolderOpen size={12} /> Choose
                </Button>
              </div>
            </Row>
            <Row label="Database file" hint={dbPath}>
              <span />
            </Row>
            <Row label="Back up or restore">
              <div className="flex gap-1.5">
                <Button size="sm" onClick={restoreFromFile}>
                  <FolderOpen size={12} /> Restore from file
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => createBackup.mutate()}
                  disabled={createBackup.isPending}
                >
                  <DatabaseBackup size={12} /> Back up now
                </Button>
              </div>
            </Row>

            <div className="py-2.5">
              {backupsLoading ? (
                <Loading label="Reading backups…" />
              ) : !backups?.length ? (
                <p className="rounded border border-dashed border-border px-3 py-3 text-center text-[12px] text-fg-muted">
                  No backups yet.
                </p>
              ) : (
                <div className="rounded border border-border">
                  {backups.map((file) => (
                    <div
                      key={file.path}
                      className="flex items-center gap-3 border-b border-border px-3 py-1.5 last:border-0"
                    >
                      <span className="min-w-0 flex-1 truncate text-[12px]">{file.name}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-fg-muted">
                        {(file.sizeBytes / 1024).toFixed(0)} KB
                      </span>
                      <span className="w-32 shrink-0 text-right text-[11px] text-fg-muted">
                        {formatDateTime(file.createdAt)}
                      </span>
                      <Button size="sm" onClick={() => setConfirmRestore(file)}>
                        <RotateCcw size={12} /> Restore
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Delete this backup"
                        className="text-[var(--danger)]"
                        onClick={() => setConfirmDelete(file)}
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Section>

          <Section title="Security">
            <Row
              label={settings.password_set === "true" ? "Change password" : "Set a password"}
              hint="Leave the new password blank to remove it"
            >
              <div className="flex gap-1.5">
                {settings.password_set === "true" && (
                  <Input
                    type="password"
                    placeholder="Current"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-8 w-28"
                  />
                )}
                <Input
                  type="password"
                  placeholder="New"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-8 w-32"
                />
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => changePassword.mutate()}
                  disabled={changePassword.isPending}
                >
                  Save
                </Button>
              </div>
            </Row>
            <Row
              label="Lock when idle"
              hint={settings.password_set === "true" ? undefined : "Needs a password first"}
            >
              <Select
                value={settings.auto_lock_minutes}
                onChange={(e) => setSetting("auto_lock_minutes", e.target.value)}
                className="w-36"
                disabled={settings.password_set !== "true"}
              >
                <option value="0">Never</option>
                <option value="5">After 5 min</option>
                <option value="15">After 15 min</option>
                <option value="30">After 30 min</option>
                <option value="60">After 1 hour</option>
              </Select>
            </Row>
          </Section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRestore !== null}
        title="Restore backup"
        message={`Replace the current database with “${confirmRestore?.name}”? A copy of the current database is saved first.`}
        confirmLabel="Restore"
        destructive={false}
        onConfirm={() => confirmRestore && restore.mutate(confirmRestore.path)}
        onCancel={() => setConfirmRestore(null)}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete backup"
        message={`Delete “${confirmDelete?.name}”? The file is removed from disk and cannot be recovered from here.`}
        onConfirm={() => confirmDelete && deleteBackup.mutate(confirmDelete.path)}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}

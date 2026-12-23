import { invoke } from "@tauri-apps/api/core";

import type {
  ActivityEntry,
  BackupFile,
  BulkContentItem,
  BulkPatch,
  CalendarDay,
  Channel,
  ChannelCard,
  Content,
  ContentFilter,
  ContentInput,
  ContentPage,
  ExportRequest,
  FreeSlot,
  ContentType,
  DashboardStats,
  Phase,
  PhaseInput,
  Playlist,
  PlaylistInput,
  ReportBundle,
  Series,
  SeriesInput,
  Settings,
  StatusCount,
  Template,
  TemplateInput,
  TemplateKind,
  TitleIdea,
} from "./types";

/** Thin typed wrapper so every call site gets argument checking. */
export const api = {
  // ---------------------------------------------------------- phases
  listPhases: (includeArchived = false) =>
    invoke<Phase[]>("list_phases", { includeArchived }),
  getPhase: (id: number) => invoke<Phase>("get_phase_cmd", { id }),
  createPhase: (input: PhaseInput) => invoke<Phase>("create_phase", { input }),
  updatePhase: (id: number, input: PhaseInput) =>
    invoke<Phase>("update_phase", { id, input }),
  setPhaseArchived: (id: number, archived: boolean) =>
    invoke<Phase>("set_phase_archived", { id, archived }),
  deletePhase: (id: number) => invoke<void>("delete_phase", { id }),
  reorderPhases: (ids: number[]) => invoke<void>("reorder_phases", { ids }),
  syncPhaseStatuses: () => invoke<Phase[]>("sync_phase_statuses"),

  // --------------------------------------------------------- content
  listContent: (filter: ContentFilter = {}) =>
    invoke<ContentPage>("list_content", { filter }),
  getContent: (id: number) => invoke<Content>("get_content_cmd", { id }),
  createContent: (input: ContentInput) =>
    invoke<Content>("create_content", { input }),
  /** One transaction for a whole batch - the phase's bulk-create form. */
  createContentBatch: (items: BulkContentItem[]) =>
    invoke<number>("create_content_batch", { items }),
  updateContent: (id: number, input: ContentInput) =>
    invoke<Content>("update_content", { id, input }),
  deleteContent: (ids: number[]) => invoke<number>("delete_content", { ids }),
  duplicateContent: (ids: number[]) =>
    invoke<Content[]>("duplicate_content", { ids }),
  bulkUpdateContent: (ids: number[], patch: BulkPatch) =>
    invoke<number>("bulk_update_content", { ids, patch }),
  renumberContent: (contentType: ContentType) =>
    invoke<number>("renumber_content", { contentType }),
  nextContentNumber: (contentType: ContentType) =>
    invoke<number>("next_content_number", { contentType }),
  todayContent: () => invoke<Content[]>("today_content"),
  calendarRange: (from: string, to: string) =>
    invoke<CalendarDay[]>("calendar_range", { from, to }),

  // ---------------------------------------- series and the title bank
  listSeries: (includeArchived = false) =>
    invoke<Series[]>("list_series", { includeArchived }),
  createSeries: (input: SeriesInput) => invoke<Series>("create_series", { input }),
  updateSeries: (id: number, input: SeriesInput) =>
    invoke<Series>("update_series", { id, input }),
  setSeriesArchived: (id: number, archived: boolean) =>
    invoke<Series>("set_series_archived", { id, archived }),
  deleteSeries: (id: number) => invoke<void>("delete_series", { id }),
  nextSeriesNumber: (seriesId: number) =>
    invoke<number>("next_series_number", { seriesId }),

  listTitleIdeas: (seriesId?: number, onlyUnused = false) =>
    invoke<TitleIdea[]>("list_title_ideas", {
      seriesId: seriesId ?? null,
      onlyUnused,
    }),
  addTitleIdeas: (seriesId: number | null, bodies: string[]) =>
    invoke<number>("add_title_ideas", { input: { seriesId, bodies } }),
  addUsedTitleIdea: (seriesId: number, body: string, contentId?: number) =>
    invoke<void>("add_used_title_idea", { seriesId, body, contentId: contentId ?? null }),
  updateTitleIdea: (id: number, body: string) =>
    invoke<void>("update_title_idea", { id, body }),
  deleteTitleIdea: (id: number) => invoke<void>("delete_title_idea", { id }),
  setTitleIdeaUsed: (id: number, used: boolean) =>
    invoke<void>("set_title_idea_used", { id, used }),

  clearAllData: () => invoke<void>("clear_all_data"),

  // ------------------------------------------------------- playlists
  listPlaylists: (includeArchived = false) =>
    invoke<Playlist[]>("list_playlists", { includeArchived }),
  createPlaylist: (input: PlaylistInput) =>
    invoke<Playlist>("create_playlist", { input }),
  updatePlaylist: (id: number, input: PlaylistInput) =>
    invoke<Playlist>("update_playlist", { id, input }),
  setPlaylistArchived: (id: number, archived: boolean) =>
    invoke<Playlist>("set_playlist_archived", { id, archived }),
  deletePlaylist: (id: number) => invoke<void>("delete_playlist", { id }),
  reorderPlaylists: (ids: number[]) => invoke<void>("reorder_playlists", { ids }),

  // ------------------------------------------------------- templates
  listTemplates: (kind?: TemplateKind) =>
    invoke<Template[]>("list_templates", { kind: kind ?? null }),
  createTemplate: (input: TemplateInput) =>
    invoke<Template>("create_template", { input }),
  updateTemplate: (id: number, input: TemplateInput) =>
    invoke<Template>("update_template", { id, input }),
  deleteTemplate: (id: number) => invoke<void>("delete_template", { id }),

  // -------------------------------------------------------- schedule
  phaseFreeSlots: (phaseId: number) =>
    invoke<FreeSlot[]>("phase_free_slots", { phaseId }),
  clearGenerated: (phaseId: number, from?: string, to?: string) =>
    invoke<number>("clear_generated", {
      phaseId,
      from: from ?? null,
      to: to ?? null,
    }),

  // ----------------------------------------------------------- stats
  dashboardStats: () => invoke<DashboardStats>("dashboard_stats"),
  reportBundle: (from?: string, to?: string) =>
    invoke<ReportBundle>("report_bundle", {
      from: from ?? null,
      to: to ?? null,
    }),
  phaseStatusCounts: (phaseId: number) =>
    invoke<StatusCount[]>("phase_status_counts", { phaseId }),

  // -------------------------------------------------------- settings
  getSettings: () => invoke<Settings>("get_settings"),
  setSetting: (key: string, value: string) =>
    invoke<void>("set_setting", { key, value }),
  setSettings: (values: Settings) => invoke<void>("set_settings", { values }),
  hasPassword: () => invoke<boolean>("has_password"),
  verifyPassword: (password: string) =>
    invoke<boolean>("verify_password", { password }),
  setPassword: (newPassword: string, current?: string) =>
    invoke<void>("set_password", { newPassword, current: current ?? null }),
  databasePath: () => invoke<string>("database_path"),
  recentActivity: (limit = 50) =>
    invoke<ActivityEntry[]>("recent_activity", { limit }),

  // -------------------------------------------------------- channels
  listChannels: () => invoke<ChannelCard[]>("list_channels"),
  currentChannel: () => invoke<Channel | null>("current_channel"),
  createChannel: (name: string, description: string, color: string) =>
    invoke<Channel>("create_channel", { name, description, color }),
  updateChannel: (id: string, name: string, description: string, color: string) =>
    invoke<Channel>("update_channel", { id, name, description, color }),
  deleteChannel: (id: string, password?: string) =>
    invoke<void>("delete_channel", { id, password: password ?? null }),
  openChannel: (id: string) => invoke<Channel>("open_channel", { id }),
  closeChannel: () => invoke<void>("close_channel"),

  // ---------------------------------------------------------- export
  exportData: (request: ExportRequest) =>
    invoke<string>("export_data", { request }),
  exportAllJson: () => invoke<string>("export_all_json"),
  writeTextFile: (path: string, contents: string) =>
    invoke<string>("write_text_file", { path, contents }),
  /** Bytes, not text - how the generated PDF reaches the disk. */
  writeBinaryFile: (path: string, bytes: Uint8Array) =>
    invoke<string>("write_binary_file", { path, bytes: Array.from(bytes) }),

  // ---------------------------------------------------------- backup
  listBackups: () => invoke<BackupFile[]>("list_backups"),
  createBackup: (label?: string) =>
    invoke<BackupFile>("create_backup", { label: label ?? null }),
  restoreBackup: (path: string) => invoke<string>("restore_backup", { path }),
  deleteBackup: (path: string) => invoke<void>("delete_backup", { path }),
  autoBackup: () => invoke<BackupFile | null>("auto_backup"),
};

/** Tauri rejects with a plain string; normalise it for the UI. */
export function errorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}

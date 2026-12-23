export type ContentType = "short" | "video";

/**
 * pending  - not finished, something is still missing
 * ready    - everything done, waiting to go up
 * scheduled- on YouTube, still private
 * published- live
 * cancelled- dropped
 */
export type ContentStatus =
  | "pending"
  | "ready"
  | "scheduled"
  | "published"
  | "cancelled";

/**
 * Never chosen by hand: the backend derives it from the phase's dates -
 * finished before today is completed, starting after today is upcoming,
 * anything spanning today is active.
 */
export type PhaseStatus = "upcoming" | "active" | "completed";

export type TemplateKind = "description" | "tags";

export interface PhaseSlot {
  id: number;
  phaseId: number;
  contentType: ContentType;
  slotTime: string;
  daysMask: number;
  sortOrder: number;
  seriesId: number | null;
  seriesName: string | null;
}

export interface PhaseSlotInput {
  contentType: ContentType;
  slotTime: string;
  daysMask: number;
  seriesId: number | null;
}

export interface PhaseDayOverride {
  id: number;
  phaseId: number;
  day: string;
  shorts: number;
  videos: number;
  /** Comma separated HH:MM list picking which upload times run that day. */
  times: string;
  note: string;
}

export interface PhaseDayOverrideInput {
  day: string;
  shorts: number;
  videos: number;
  times: string;
  note: string;
}

export interface Phase {
  id: number;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  status: PhaseStatus;
  shortsPerDay: number;
  videosPerDay: number;
  color: string;
  notes: string;
  sortOrder: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  durationDays: number;
  daysElapsed: number;
  daysRemaining: number;
  plannedShorts: number;
  plannedVideos: number;
  plannedTotal: number;
  contentTotal: number;
  contentDone: number;
  progressPercent: number;
  slots: PhaseSlot[];
  overrides: PhaseDayOverride[];
}

export interface PhaseInput {
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  shortsPerDay: number;
  videosPerDay: number;
  color: string;
  notes: string;
  slots: PhaseSlotInput[];
  overrides: PhaseDayOverrideInput[];
}

export interface Content {
  id: number;
  contentNumber: number;
  contentType: ContentType;
  title: string;
  description: string;
  tags: string;
  phaseId: number | null;
  playlistId: number | null;
  status: ContentStatus;
  plannedDate: string | null;
  plannedTime: string | null;
  uploadedAt: string | null;
  videoUrl: string;
  notes: string;
  seriesId: number | null;
  seriesNumber: number | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  phaseName: string | null;
  playlistTitle: string | null;
  seriesName: string | null;
  /** "Puzzle Quest #012" - how the item is referred to in titles. */
  seriesLabel: string | null;
  /** Position inside its phase and playlist, counted rather than stored. */
  phaseNumber: number | null;
  playlistNumber: number | null;
}

/** Every field is optional: omitted keys are left untouched by the backend. */
export interface ContentInput {
  contentType?: ContentType;
  contentNumber?: number;
  title?: string;
  description?: string;
  tags?: string;
  phaseId?: number | null;
  playlistId?: number | null;
  status?: ContentStatus;
  plannedDate?: string | null;
  plannedTime?: string | null;
  uploadedAt?: string | null;
  videoUrl?: string;
  notes?: string;
  seriesId?: number | null;
  seriesNumber?: number | null;
  archived?: boolean;
  /** Claim this title idea and mark it used. */
  titleIdeaId?: number;
}

export interface ContentFilter {
  /** One box, every field: title, description, tags, notes, number, series,
   *  playlist and phase are all matched. */
  search?: string;
  phaseId?: number;
  playlistId?: number;
  contentType?: ContentType | "";
  statuses?: ContentStatus[];
  dateFrom?: string;
  dateTo?: string;
  seriesId?: number;
  includeArchived?: boolean;
  onlyArchived?: boolean;
  sortBy?: "planned" | "number" | "title" | "status" | "type" | "created" | "updated";
  sortDir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface ContentPage {
  items: Content[];
  total: number;
}

export interface Playlist {
  id: number;
  title: string;
  description: string;
  notes: string;
  color: string;
  sortOrder: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  contentCount: number;
  uploadedCount: number;
}

export interface PlaylistInput {
  title: string;
  description: string;
  notes: string;
  color: string;
}

/**
 * A named block of reusable text. `body` is read according to `kind`:
 * free paragraphs for a description, a comma separated list for tags.
 * Title banks are not templates - they belong to a series.
 */
export interface Template {
  id: number;
  name: string;
  kind: TemplateKind;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateInput {
  name: string;
  kind: TemplateKind;
  body: string;
}

export interface StatusCount {
  status: ContentStatus;
  count: number;
}

export interface TypeProgress {
  contentType: ContentType;
  planned: number;
  done: number;
  remaining: number;
}

export interface DayCount {
  date: string;
  total: number;
  done: number;
}

/** One day split by status - the reports' daily activity chart. */
export interface DayStatusCount {
  date: string;
  pending: number;
  ready: number;
  scheduled: number;
  published: number;
  cancelled: number;
}

/** A playlist or a series, reported the same way. */
export interface GroupStat {
  id: number;
  title: string;
  color: string;
  total: number;
  done: number;
}

export interface DashboardStats {
  activePhase: Phase | null;
  totalContent: number;
  totalDone: number;
  totalPending: number;
  todayTotal: number;
  todayDone: number;
  overdue: number;
  statusCounts: StatusCount[];
  typeProgress: TypeProgress[];
  /** The month ahead, starting today. */
  next30Days: DayCount[];
  today: Content[];
  upcoming: Content[];
}

export interface ReportBundle {
  generatedAt: string;
  /** The window the daily chart covers. */
  from: string;
  to: string;
  totalContent: number;
  totalDone: number;
  totalRemaining: number;
  overdue: number;
  archived: number;
  statusCounts: StatusCount[];
  typeProgress: TypeProgress[];
  phases: Phase[];
  playlists: GroupStat[];
  series: GroupStat[];
  daily: DayStatusCount[];
}

export interface CalendarDay {
  date: string;
  items: Content[];
}

export interface BackupFile {
  name: string;
  path: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BulkPatch {
  status?: ContentStatus;
  phaseId?: number | null;
  playlistId?: number | null;
  seriesId?: number | null;
  plannedDate?: string | null;
  plannedTime?: string | null;
  archived?: boolean;
  shiftDays?: number;
}

export interface ActivityEntry {
  entity: string;
  entityId: number | null;
  action: string;
  detail: string;
  createdAt: string;
}

export type Settings = Record<string, string>;

/**
 * One YouTube channel. Each has its own database file, so two channels never
 * see each other's phases, series, playlists or content.
 */
export interface Channel {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
}

/** A channel plus what its card on the picker shows. */
export interface ChannelCard extends Channel {
  contentCount: number;
  phaseCount: number;
  sizeBytes: number;
  lastOpened: boolean;
  /** A password guards this channel. */
  locked: boolean;
}

/** Which datasets an export includes. */
export type ExportDataset =
  | "content"
  | "phases"
  | "series"
  | "playlists"
  | "templates"
  | "titles"
  | "report";

export interface ExportRequest {
  format: string;
  datasets: ExportDataset[];
  filter?: ContentFilter;
  from?: string | null;
  to?: string | null;
}

export interface Series {
  id: number;
  name: string;
  numberLabel: string;
  description: string;
  color: string;
  sortOrder: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  contentCount: number;
  uploadedCount: number;
  nextNumber: number;
  ideasTotal: number;
  ideasUnused: number;
}

/** No item label: numbering reads "<name> #001" everywhere, set globally. */
export interface SeriesInput {
  name: string;
  description: string;
  color: string;
}

export interface TitleIdea {
  id: number;
  seriesId: number | null;
  body: string;
  usedAt: string | null;
  usedByContentId: number | null;
  sortOrder: number;
}


/** One upload a phase plans, and what already occupies it. */
export interface FreeSlot {
  date: string;
  time: string;
  contentType: ContentType;
  seriesId: number | null;
  takenBy: string | null;
}

/** One item the phase's bulk-create form will write. */
export interface BulkContentItem {
  contentType: ContentType;
  plannedDate: string;
  plannedTime: string;
  title: string;
  description: string;
  tags: string;
  status: ContentStatus;
  seriesId: number | null;
  playlistId: number | null;
  titleIdeaId?: number;
}

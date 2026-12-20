export type Priority = 1 | 2 | 3 | 4 // 1 = highest, 4 = none
export interface Base { id: string; createdAt: string; updatedAt: string }

export interface Recurrence {
  freq: 'day' | 'week' | 'month' | 'year'
  interval: number
  byWeekday?: number[]      // 0=Sun..6=Sat (week freq)
  monthDay?: number         // 1..31, -1 = last day (month freq)
  afterCompletion?: boolean // "every!": next date counted from completion day
  until?: string            // YYYY-MM-DD inclusive
}
export interface Reminder { id: string; minutesBefore?: number; at?: string /* ISO instant */ }
export interface Comment { id: string; text: string; at: string }
export interface LinkRef { id: string; url: string; name: string }

export interface Task extends Base {
  title: string; description: string
  dueDate: string | null; dueTime: string | null; durationMin: number | null
  priority: Priority
  projectId: string | null; sectionId: string | null; parentId: string | null
  labelIds: string[]; recurrence: Recurrence | null; reminders: Reminder[]
  comments: Comment[]; links: LinkRef[]
  completed: boolean; completedAt: string | null; completedCount: number
  archived: boolean; order: number; noteId?: string | null
}
export type ProjectStatus = 'active' | 'on_hold' | 'completed' | 'archived'
export interface Project extends Base {
  name: string; description: string; color: string; icon: string
  startDate: string | null; targetDate: string | null; status: ProjectStatus
  folderId: string | null; order: number; favorite: boolean
}
export interface Folder extends Base { name: string; order: number }
export interface Section extends Base { projectId: string; name: string; order: number }
export interface Label extends Base { name: string; color: string }
export interface SavedFilter extends Base { name: string; query: string; color: string; order: number }
export interface Completion extends Base { taskId: string; title: string; projectId: string | null; priority: Priority; at: string; date: string }

export interface CalEvent extends Base {
  title: string; description: string; location: string
  date: string; endDate: string | null; startTime: string | null; endTime: string | null
  allDay: boolean; color: string; tz: string
  recurrence: Recurrence | null; reminders: Reminder[]
  exceptions: string[] // occurrence dates deleted from a recurring series
}

export interface Habit extends Base {
  name: string; description: string; color: string
  schedule: { type: 'daily' | 'weekdays' | 'custom' | 'weekly'; days: number[]; timesPerWeek: number }
  reminderTime: string | null; startDate: string; paused: boolean; archived: boolean
}
export interface HabitLog extends Base { habitId: string; date: string }

export interface NoteFolder extends Base { name: string }
export interface Note extends Base {
  title: string; html: string; folderId: string | null; tags: string[]
  pinned: boolean; archived: boolean; projectId: string | null; goalId: string | null
}

export interface Category extends Base { name: string; type: 'income' | 'expense'; color: string }
export interface Transaction extends Base {
  type: 'income' | 'expense'; amount: number; currency: string; category: string; date: string; note: string
}
export interface Budget extends Base { category: string; amount: number; currency: string; month: string /* YYYY-MM */ }
export interface SavingsGoal extends Base { name: string; target: number; saved: number; currency: string; targetDate: string | null }

export type GoalPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'long'
export interface Goal extends Base {
  title: string; description: string; period: GoalPeriod; targetDate: string | null
  status: 'active' | 'achieved' | 'paused' | 'dropped'
  milestones: { id: string; title: string; done: boolean }[]
  projectIds: string[]; manualProgress: number
}
export interface AppNotification extends Base { title: string; body: string; kind: 'task' | 'event' | 'habit' | 'system'; read: boolean; refId?: string }

export type ActivityCol = 'tasks' | 'projects' | 'sections' | 'labels'
export interface ActivityItem { col: ActivityCol; id: string; title: string; op: 'created' | 'updated' | 'deleted'; fields?: string[] }
/** One entry in the account's private activity history. `snapshot` keeps deleted records so they can be restored. */
export interface Activity extends Base {
  at: string; action: string; kind: 'do' | 'undo' | 'restore'
  actor: string; device: string
  items: ActivityItem[]; count: number; projectIds: string[]
  snapshot: { col: ActivityCol | 'completions'; record: { id: string } & Record<string, unknown> }[] | null
  /** Links the deletion removed from records it kept (e.g. tasks moved to the Inbox when their project was
   *  deleted, a label taken off tasks). Restoring puts them back. */
  relinks?: { id: string; field: 'projectId' | 'sectionId' | 'parentId' | 'labelIds'; value: string }[] | null
  restoredAt: string | null
}

export const COLLECTIONS = ['tasks','projects','folders','sections','labels','filters','completions','events','habits','habitLogs','noteFolders','notes','categories','transactions','budgets','savingsGoals','goals','notifications','activity'] as const
export type CollectionName = typeof COLLECTIONS[number]
export interface CollectionMap {
  tasks: Task; projects: Project; folders: Folder; sections: Section; labels: Label; filters: SavedFilter
  completions: Completion; events: CalEvent; habits: Habit; habitLogs: HabitLog; noteFolders: NoteFolder
  notes: Note; categories: Category; transactions: Transaction; budgets: Budget; savingsGoals: SavingsGoal
  goals: Goal; notifications: AppNotification; activity: Activity
}
export type DataState = { [K in CollectionName]: CollectionMap[K][] }

export type WidgetId = 'today'|'overdue'|'upcoming'|'calendar'|'projects'|'habits'|'finance'|'goals'|'quickadd'|'summary'
export interface Prefs {
  theme: 'dark' | 'light' | 'system'; accent: string; language: string; timezone: string
  dateFormat: 'MDY' | 'DMY' | 'YMD'; weekStart: 0 | 1 | 6; workStart: string; workEnd: string; workDays: number[]
  widgets: { id: WidgetId; visible: boolean }[]
  notify: { browser: boolean; tasks: boolean; events: boolean; habits: boolean }
  privacy: { hideAmounts: boolean }
  baseCurrency: string
  goalsText: string[]; categoriesText: string[]
  onboarded: boolean
}
export interface Profile { id: string; email: string; name: string; createdAt: string }

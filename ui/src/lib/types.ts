export interface User {
  name: string; email: string | null; guest: boolean; onboarded: boolean; today: string;
  tz: string; demo: boolean;
}
export type IconName = "sach" | "tai-nghe" | "ma" | "ve" | "tinh" | "nhac" | "ngon-ngu" | "mang" | "thi" | "the-thao";
export interface Goal {
  id: number; icon: IconName; name: string; color: number; minutes: number; status: "active" | "paused";
  target: number | null; exam_date: string | null; cert_date: string | null; valid_months: number | null;
  topics: number; topics_done: number; spent: number;
}
export interface Session {
  id: number; goal_id: number; date: string; start: number; minutes: number; kind: "plan" | "makeup" | "extra";
  status: "planned" | "done" | "skipped"; actual: number | null; note: string; topic_id: number | null; topic: string | null;
  makes_up: number | null; made_up: boolean; made_done: boolean; suggest?: { id: number; title: string } | null;
}
export interface Lunar { day: number; month: number; leap: boolean; year: string }
export interface Day { date: string; today: string; lunar: Lunar; break: string | null; sessions: Session[]; next: string | null }
export interface CatchUp { action: "none" | "makeup" | "let_go"; missed: Session[]; slot: { date: string; start: number; end: number } | null }
export interface DayView extends Day { catch_up: CatchUp | null; goals: Goal[] }
export interface Slot { weekday: number; start: number; end: number; buffer: boolean }
export interface Block { id: number; weekday: number; start: number; minutes: number; goal_id: number }
export interface Break { id: number; start: string; end: string; label: string }
export interface Plan { slots: Slot[]; blocks: Block[]; breaks: Break[]; goals: Goal[]; tet: string }
export interface Week { monday: string; today: string; days: Day[]; goals: Goal[]; slots: Slot[]; blocks: Block[]; breaks: Break[] }
export interface Score { id: number; date: string; score: number; note: string }
export interface Ready { n: number; mean: number | null; ready: boolean }
export interface Cert { got: string; review: string; retake: string; expires: string; phase: "valid" | "review" | "retake" | "expired"; days_left: number }
export interface GoalProgress extends Goal { scores: Score[]; ready: Ready | null; cert: Cert | null }
export type DayState = "done" | "partial" | "missed" | "todo" | "rest" | "break" | "before";
export interface Progress {
  today: string; weeks: { monday: string; planned: number; done: Record<string, number> }[];
  days: { date: string; state: DayState; minutes: number }[]; rhythm: { kept: number; due: number }; goals: GoalProgress[];
}
export interface Defaults { slots: Slot[]; max_goals: number }
export interface Topic { id: number; section: string; title: string; done: string | null }
export interface Info { contact: string; email: boolean }

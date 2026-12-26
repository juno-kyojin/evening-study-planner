import { QueryCache, QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, api, get, message } from "./api";
import type { DayView, Defaults, Info, Plan, Progress, Topic, User, Week } from "./types";

export const client = new QueryClient({
  queryCache: new QueryCache({
    onError: (e, q) => {
      if (e instanceof ApiError && e.code === "login") { // phiên hết hạn: hỏi lại, trang tự chuyển tới đăng nhập
        if (q.queryKey[0] !== "me") void client.invalidateQueries({ queryKey: ["me"] });
      } else if (q.state.data !== undefined) toast.error(`Chưa cập nhật được. ${message(e)}`, { id: "refresh" });
    },
  }),
  defaultOptions: { mutations: { networkMode: "always" }, queries: { networkMode: "always", staleTime: 20_000, retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status > 0 && e.status < 500) } },
});
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => get<{ user: User | null }>("/me"), staleTime: 60_000 });
export const useUser = () => useMe().data!.user!;
export const useDay = (on?: string) => useQuery({ queryKey: ["day", on ?? "today"], queryFn: () => get<DayView>("/day" + (on ? `?on=${on}` : "")) });
export const useWeek = (on?: string) => useQuery({ queryKey: ["week", on ?? "now"], queryFn: () => get<Week>("/week" + (on ? `?on=${on}` : "")), placeholderData: (old) => old });
export const useProgress = () => useQuery({ queryKey: ["progress"], queryFn: () => get<Progress>("/progress") });
export const usePlan = (enabled = true, fresh = false) => useQuery({ queryKey: ["plan"], queryFn: () => get<Plan>("/plan"), enabled, refetchOnMount: fresh ? "always" : true });
export const useDefaults = () => useQuery({ queryKey: ["defaults"], queryFn: () => get<Defaults>("/defaults"), staleTime: Infinity });
export const useTopics = (goal: number | undefined) => useQuery({ queryKey: ["topics", goal], queryFn: () => get<{ topics: Topic[] }>(`/goals/${goal}/topics`), enabled: goal !== undefined });
export const useInfo = () => useQuery({ queryKey: ["info"], queryFn: () => get<Info>("/info"), staleTime: Infinity });
/** Dữ liệu chung của bản cài, không thuộc về người dùng nào nên không cần tải lại. */
export const personal = (q: { queryKey: readonly unknown[] }) => !["defaults", "info"].includes(String(q.queryKey[0]));

/** Gửi thay đổi, làm mới mọi dữ liệu liên quan, báo kết quả. Biểu mẫu tự hiện lỗi thì đặt `quiet`. */
export function useChange() {
  const q = useQueryClient();
  const m = useMutation({
    mutationFn: ({ method, path, body }: { method: string; path: string; body?: unknown; done?: string; quiet?: boolean }) => api<unknown>(method, path, body),
    onSuccess: async (_, v) => {
      await q.invalidateQueries({ predicate: personal });
      if (v.done) toast.success(v.done);
    },
    onError: (e, v) => {
      if (e instanceof ApiError && e.code === "login") void q.invalidateQueries({ queryKey: ["me"] });
      if (!v.quiet) toast.error(message(e));
    },
  });
  return {
    busy: m.isPending,
    /** Ném lỗi, dùng trong biểu mẫu. */
    send: (method: string, path: string, body?: unknown, done?: string) => m.mutateAsync({ method, path, body, ...(done && { done }), quiet: true }),
    /** Không ném lỗi, dùng cho nút bấm. */
    fire: (method: string, path: string, body?: unknown, done?: string) => m.mutate({ method, path, body, ...(done && { done }) }),
  };
}
export const missed = (s: { status: string; date: string; made_up: boolean }, today: string) => s.status === "planned" && s.date < today && !s.made_up;

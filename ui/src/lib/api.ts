export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) { super(message); }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      method,
      headers: { "x-moitoi": "1", ...(body !== undefined && { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Không có mạng. Kiểm tra kết nối rồi thử lại.", "offline", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? "Máy chủ gặp lỗi. Thử lại sau ít phút.", data.code ?? "error", res.status);
  return data as T;
}
export const get = <T>(path: string) => api<T>("GET", path);
export const message = (e: unknown) => (e instanceof ApiError ? e.message : "Có lỗi xảy ra. Tải lại trang rồi thử lại.");

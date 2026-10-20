export class ApiError extends Error {
  constructor(public status: number, message: string, public errors: Record<string, string> = {}) { super(message); }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + url, {
      method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError(0, 'The planner didn’t respond. Your data is safe; try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.message || (res.status === 400 ? 'Some fields need attention.' : 'Something went wrong.'), data.errors || {});
  return data as T;
}

export const api = {
  get: <T>(url: string) => call<T>('GET', url),
  post: <T = { id: string }>(url: string, body: unknown = {}) => call<T>('POST', url, body),
  put: <T = { id: string }>(url: string, body: unknown) => call<T>('PUT', url, body),
  patch: <T = unknown>(url: string, body: unknown) => call<T>('PATCH', url, body),
  del: <T = unknown>(url: string) => call<T>('DELETE', url)
};

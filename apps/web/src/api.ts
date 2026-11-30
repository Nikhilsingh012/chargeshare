const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api/v1';

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('charge-share-token');
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) localStorage.removeItem('charge-share-token');
    throw Object.assign(new Error(body.error ?? 'Request failed.'), { body, status: response.status });
  }
  return body as T;
}

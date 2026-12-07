import type {
  AuthResponse,
  PaginatedTasksResponse,
  Task,
  TaskList,
  TaskPriority,
  TaskQueryParams,
  User,
} from "./types";

const API_BASE = import.meta.env.VITE_API_URL || "";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      (data && typeof data.detail === "string" && data.detail) ||
      (data && Array.isArray(data.detail) && data.detail[0]?.msg) ||
      `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export const api = {
  signup(name: string, email: string, password: string): Promise<AuthResponse> {
    return request<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
  },

  login(email: string, password: string): Promise<AuthResponse> {
    return request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },

  me(token: string): Promise<User> {
    return request<User>("/api/auth/me", {}, token);
  },

  getLists(token: string): Promise<TaskList[]> {
    return request<TaskList[]>("/api/lists", {}, token);
  },

  createList(token: string, name: string): Promise<TaskList> {
    return request<TaskList>(
      "/api/lists",
      {
        method: "POST",
        body: JSON.stringify({ name }),
      },
      token,
    );
  },

  deleteList(token: string, listId: number): Promise<void> {
    return request<void>(`/api/lists/${listId}`, { method: "DELETE" }, token);
  },

  getTasks(token: string, query: TaskQueryParams = {}): Promise<PaginatedTasksResponse> {
    const params = new URLSearchParams();
    if (query.listId !== null && query.listId !== undefined) {
      params.set("list_id", String(query.listId));
    }
    if (query.status) {
      params.set("status", query.status);
    }
    if (query.q && query.q.trim()) {
      params.set("q", query.q.trim());
    }
    if (query.sortBy) {
      params.set("sort_by", query.sortBy);
    }
    if (query.sortOrder) {
      params.set("sort_order", query.sortOrder);
    }
    if (query.page) {
      params.set("page", String(query.page));
    }
    if (query.pageSize) {
      params.set("page_size", String(query.pageSize));
    }
    const qs = params.toString();
    return request<PaginatedTasksResponse>(`/api/tasks${qs ? `?${qs}` : ""}`, {}, token);
  },

  createTask(
    token: string,
    payload: {
      title: string;
      list_id: number;
      priority: TaskPriority;
      due_date: string | null;
    },
  ): Promise<Task> {
    return request<Task>(
      "/api/tasks",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      token,
    );
  },

  updateTask(
    token: string,
    taskId: number,
    payload: {
      title?: string;
      is_done?: boolean;
      list_id?: number;
      priority?: TaskPriority;
      due_date?: string | null;
    },
  ): Promise<Task> {
    return request<Task>(
      `/api/tasks/${taskId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
      token,
    );
  },

  deleteTask(token: string, taskId: number): Promise<void> {
    return request<void>(`/api/tasks/${taskId}`, { method: "DELETE" }, token);
  },
};

export type TaskPriority = "low" | "medium" | "high";
export type TaskStatusFilter = "all" | "active" | "completed";
export type TaskSortBy = "created_at" | "due_date" | "priority";
export type SortOrder = "asc" | "desc";

export interface User {
  id: number;
  name: string;
  email: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface TaskList {
  id: number;
  name: string;
  user_id: number;
  created_at: string;
  task_count: number;
}

export interface Task {
  id: number;
  title: string;
  is_done: boolean;
  priority: TaskPriority;
  due_date: string | null;
  list_id: number;
  list_name: string;
  user_id: number;
  created_at: string;
  updated_at: string;
}

export interface PaginatedTasksResponse {
  items: Task[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface TaskQueryParams {
  listId?: number | null;
  status?: TaskStatusFilter;
  q?: string;
  sortBy?: TaskSortBy;
  sortOrder?: SortOrder;
  page?: number;
  pageSize?: number;
}

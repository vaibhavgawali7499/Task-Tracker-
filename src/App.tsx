import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, api } from "./api";
import { AuthForm } from "./components/AuthForm";
import { TaskRow } from "./components/TaskRow";
import type {
  AuthResponse,
  SortOrder,
  Task,
  TaskList,
  TaskPriority,
  TaskSortBy,
  TaskStatusFilter,
  User,
} from "./types";

const TOKEN_STORAGE_KEY = "task_tracker_token";

export function App() {
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY),
  );
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(Boolean(token));

  const [lists, setLists] = useState<TaskList[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [totalTasks, setTotalTasks] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [selectedListId, setSelectedListId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState<TaskSortBy>("created_at");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [newListName, setNewListName] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskListId, setNewTaskListId] = useState<number | "">("");
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>("medium");
  const [newTaskDueDate, setNewTaskDueDate] = useState("");

  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogout = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setLists([]);
    setTasks([]);
    setSelectedListId(null);
    setPage(1);
    setError(null);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadLists = useCallback(
    async (authToken: string) => {
      const data = await api.getLists(authToken);
      setLists(data);
      setNewTaskListId((prev) => {
        if (selectedListId !== null) return selectedListId;
        if (prev && data.some((l) => l.id === prev)) return prev;
        return data[0]?.id ?? "";
      });
    },
    [selectedListId],
  );

  const loadTasks = useCallback(
    async (authToken: string) => {
      const data = await api.getTasks(authToken, {
        listId: selectedListId,
        status: statusFilter,
        q: debouncedSearch,
        sortBy,
        sortOrder,
        page,
        pageSize,
      });
      setTasks(data.items);
      setTotalTasks(data.total);
      setTotalPages(data.total_pages);
      if (page > data.total_pages) {
        setPage(data.total_pages);
      }
    },
    [selectedListId, statusFilter, debouncedSearch, sortBy, sortOrder, page, pageSize],
  );

  useEffect(() => {
    if (!token) {
      setAuthChecking(false);
      return;
    }

    let cancelled = false;
    setAuthChecking(true);
    api
      .me(token)
      .then((currentUser) => {
        if (!cancelled) {
          setUser(currentUser);
        }
      })
      .catch(() => {
        if (!cancelled) {
          handleLogout();
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuthChecking(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, handleLogout]);

  useEffect(() => {
    if (!token || !user) return;
    let cancelled = false;
    setLoadingData(true);
    setError(null);

    Promise.all([loadLists(token), loadTasks(token)])
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          handleLogout();
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load tasks");
      })
      .finally(() => {
        if (!cancelled) setLoadingData(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, user, loadLists, loadTasks, handleLogout]);

  function handleAuthSuccess(auth: AuthResponse) {
    localStorage.setItem(TOKEN_STORAGE_KEY, auth.access_token);
    setToken(auth.access_token);
    setUser(auth.user);
    setSelectedListId(null);
    setPage(1);
  }

  async function handleCreateList(e: FormEvent) {
    e.preventDefault();
    if (!token || !newListName.trim()) return;
    setError(null);
    try {
      const created = await api.createList(token, newListName.trim());
      setNewListName("");
      await loadLists(token);
      setSelectedListId(created.id);
      setNewTaskListId(created.id);
      setPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create list");
    }
  }

  async function handleDeleteList(listId: number) {
    if (!token) return;
    setError(null);
    try {
      await api.deleteList(token, listId);
      if (selectedListId === listId) {
        setSelectedListId(null);
        setPage(1);
      }
      await Promise.all([loadLists(token), loadTasks(token)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete list");
    }
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    if (!token || !newTaskTitle.trim() || !newTaskListId) return;
    setError(null);
    try {
      await api.createTask(token, {
        title: newTaskTitle.trim(),
        list_id: Number(newTaskListId),
        priority: newTaskPriority,
        due_date: newTaskDueDate || null,
      });
      setNewTaskTitle("");
      setNewTaskPriority("medium");
      setNewTaskDueDate("");
      setPage(1);
      await Promise.all([loadLists(token), loadTasks(token)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create task");
    }
  }

  async function handleToggleDone(task: Task) {
    if (!token) return;
    setError(null);
    try {
      await api.updateTask(token, task.id, { is_done: !task.is_done });
      await loadTasks(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update task");
    }
  }

  async function handleEditTask(
    taskId: number,
    payload: { title: string; priority: TaskPriority; due_date: string | null },
  ) {
    if (!token) return;
    setError(null);
    try {
      await api.updateTask(token, taskId, payload);
      await loadTasks(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save task changes");
      throw err;
    }
  }

  async function handleDeleteTask(taskId: number) {
    if (!token) return;
    setError(null);
    try {
      await api.deleteTask(token, taskId);
      await Promise.all([loadLists(token), loadTasks(token)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete task");
    }
  }

  const groupedTasks = useMemo(() => {
    const groups = new Map<number, { listName: string; items: Task[] }>();
    for (const task of tasks) {
      const existing = groups.get(task.list_id);
      if (existing) {
        existing.items.push(task);
      } else {
        groups.set(task.list_id, { listName: task.list_name, items: [task] });
      }
    }
    return Array.from(groups.entries());
  }, [tasks]);

  if (authChecking) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Loading your workspace...</p>
      </div>
    );
  }

  if (!token || !user) {
    return <AuthForm onSuccess={handleAuthSuccess} />;
  }

  const selectedList = lists.find((l) => l.id === selectedListId) || null;
  const totalCount = lists.reduce((acc, item) => acc + item.task_count, 0);

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-badge small">✓</div>
          <div>
            <strong>Task Tracker</strong>
            <span className="user-email">{user.email}</span>
          </div>
        </div>

        <nav className="list-nav">
          <div className="nav-label">Views</div>
          <button
            type="button"
            className={`list-item ${selectedListId === null ? "active" : ""}`}
            onClick={() => {
              setSelectedListId(null);
              setPage(1);
            }}
          >
            <span>All Lists (Grouped)</span>
            <span className="pill">{totalCount}</span>
          </button>

          <div className="nav-label">Your Lists</div>
          {lists.map((list) => (
            <div
              key={list.id}
              className={`list-row ${selectedListId === list.id ? "active" : ""}`}
            >
              <button
                type="button"
                className="list-select-btn"
                onClick={() => {
                  setSelectedListId(list.id);
                  setNewTaskListId(list.id);
                  setPage(1);
                }}
              >
                <span>{list.name}</span>
                <span className="pill">{list.task_count}</span>
              </button>
              <button
                type="button"
                className="icon-btn danger"
                title={`Delete ${list.name}`}
                onClick={() => handleDeleteList(list.id)}
              >
                ×
              </button>
            </div>
          ))}
        </nav>

        <form onSubmit={handleCreateList} className="new-list-form">
          <input
            type="text"
            placeholder="New list (e.g. Work)"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            maxLength={100}
          />
          <button type="submit" className="btn-secondary" disabled={!newListName.trim()}>
            Add
          </button>
        </form>

        <div className="sidebar-footer">
          <div className="user-chip">Signed in as {user.name}</div>
          <button type="button" className="btn-ghost" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="main-header">
          <div>
            <h1>{selectedList ? selectedList.name : "All Tasks"}</h1>
            <p className="subtitle">
              {selectedList
                ? `Showing tasks in "${selectedList.name}"`
                : "Viewing your tasks grouped by list"}
            </p>
          </div>
        </header>

        {error && <div className="error-banner">{error}</div>}

        <section className="card composer-card">
          {lists.length === 0 ? (
            <p className="empty-hint">Create a list in the sidebar to start adding tasks.</p>
          ) : (
            <form onSubmit={handleCreateTask} className="task-composer">
              <input
                type="text"
                placeholder="What needs to get done?"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                maxLength={255}
                required
              />
              <select
                value={selectedListId ?? newTaskListId}
                onChange={(e) => setNewTaskListId(Number(e.target.value))}
                disabled={selectedListId !== null}
                aria-label="Select task list"
              >
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </select>
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                aria-label="Task priority"
              >
                <option value="low">Low priority</option>
                <option value="medium">Medium priority</option>
                <option value="high">High priority</option>
              </select>
              <input
                type="date"
                value={newTaskDueDate}
                onChange={(e) => setNewTaskDueDate(e.target.value)}
                aria-label="Due date"
              />
              <button
                type="submit"
                className="btn-primary"
                disabled={!newTaskTitle.trim() || !newTaskListId}
              >
                Add Task
              </button>
            </form>
          )}
        </section>

        <section className="card toolbar-card">
          <div className="filter-tabs" role="tablist" aria-label="Task status filter">
            {(["all", "active", "completed"] as TaskStatusFilter[]).map((status) => (
              <button
                key={status}
                type="button"
                className={`filter-tab ${statusFilter === status ? "active" : ""}`}
                onClick={() => {
                  setStatusFilter(status);
                  setPage(1);
                }}
              >
                {status === "all" ? "All" : status === "active" ? "Active" : "Completed"}
              </button>
            ))}
          </div>

          <div className="toolbar-controls">
            <input
              type="search"
              className="search-input"
              placeholder="Search tasks by title..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search tasks"
            />
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as TaskSortBy);
                setPage(1);
              }}
              aria-label="Sort by"
            >
              <option value="created_at">Sort: Created</option>
              <option value="due_date">Sort: Due Date</option>
              <option value="priority">Sort: Priority</option>
            </select>
            <select
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as SortOrder);
                setPage(1);
              }}
              aria-label="Sort order"
            >
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>
        </section>

        <section className="tasks-section">
          {loadingData ? (
            <div className="card empty-state">Loading tasks...</div>
          ) : tasks.length === 0 ? (
            <div className="card empty-state">
              <p>
                {debouncedSearch || statusFilter !== "all"
                  ? "No tasks match your current filters."
                  : "No tasks here yet. Add your first task above!"}
              </p>
            </div>
          ) : selectedListId === null ? (
            <div className="grouped-lists">
              {groupedTasks.map(([listId, group]) => (
                <div key={listId} className="card group-card">
                  <div className="group-header">
                    <h2>{group.listName}</h2>
                    <span className="pill">{group.items.length}</span>
                  </div>
                  <ul className="task-list">
                    {group.items.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        onToggleDone={handleToggleDone}
                        onSaveEdit={handleEditTask}
                        onDelete={handleDeleteTask}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <div className="card">
              <ul className="task-list">
                {tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    onToggleDone={handleToggleDone}
                    onSaveEdit={handleEditTask}
                    onDelete={handleDeleteTask}
                  />
                ))}
              </ul>
            </div>
          )}

          {totalTasks > 0 && (
            <div className="pagination-bar card">
              <div className="pagination-summary">
                Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalTasks}{" "}
                {totalTasks === 1 ? "task" : "tasks"})
              </div>
              <div className="pagination-controls">
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="Tasks per page"
                >
                  <option value={10}>10 / page</option>
                  <option value={20}>20 / page</option>
                  <option value={50}>50 / page</option>
                </select>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;

import { FormEvent, useState } from "react";
import type { Task, TaskPriority } from "../types";

interface TaskRowProps {
  task: Task;
  onToggleDone: (task: Task) => Promise<void>;
  onSaveEdit: (
    taskId: number,
    payload: { title: string; priority: TaskPriority; due_date: string | null },
  ) => Promise<void>;
  onDelete: (taskId: number) => Promise<void>;
}

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

function isOverdue(dueDate: string | null, isDone: boolean): boolean {
  if (!dueDate || isDone) return false;
  const today = new Date().toISOString().slice(0, 10);
  return dueDate < today;
}

export function TaskRow({ task, onToggleDone, onSaveEdit, onDelete }: TaskRowProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [dueDate, setDueDate] = useState(task.due_date || "");
  const [saving, setSaving] = useState(false);

  function startEdit() {
    setTitle(task.title);
    setPriority(task.priority);
    setDueDate(task.due_date || "");
    setEditing(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onSaveEdit(task.id, {
        title: trimmed,
        priority,
        due_date: dueDate || null,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <li className="task-item editing">
        <form onSubmit={handleSave} className="task-edit-form">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={255}
            required
            autoFocus
            aria-label="Edit task title"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            aria-label="Edit priority"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            aria-label="Edit due date"
          />
          <div className="edit-actions">
            <button type="submit" className="btn-primary small" disabled={saving || !title.trim()}>
              {saving ? "Saving..." : "Save"}
            </button>
            <button
              type="button"
              className="btn-secondary small"
              onClick={() => setEditing(false)}
              disabled={saving}
            >
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  const overdue = isOverdue(task.due_date, task.is_done);

  return (
    <li className={`task-item ${task.is_done ? "done" : ""}`}>
      <label className="task-check">
        <input
          type="checkbox"
          checked={task.is_done}
          onChange={() => onToggleDone(task)}
        />
        <span className="task-title">{task.title}</span>
      </label>

      <div className="task-meta">
        <span className={`priority-badge priority-${task.priority}`}>
          {PRIORITY_LABELS[task.priority]}
        </span>
        {task.due_date && (
          <span className={`due-badge ${overdue ? "overdue" : ""}`}>
            Due {task.due_date}
          </span>
        )}
        <button type="button" className="btn-text" onClick={startEdit}>
          Edit
        </button>
        <button
          type="button"
          className="btn-danger-text"
          onClick={() => onDelete(task.id)}
        >
          Delete
        </button>
      </div>
    </li>
  );
}

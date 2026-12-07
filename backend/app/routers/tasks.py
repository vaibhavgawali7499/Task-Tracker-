import math
from enum import Enum

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Task, TaskList, TaskPriority, User
from app.schemas import PaginatedTasksResponse, TaskCreate, TaskResponse, TaskUpdate
from app.security import get_current_user

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


class TaskStatusFilter(str, Enum):
    ALL = "all"
    ACTIVE = "active"
    COMPLETED = "completed"


class TaskSortBy(str, Enum):
    CREATED_AT = "created_at"
    DUE_DATE = "due_date"
    PRIORITY = "priority"


class SortOrder(str, Enum):
    ASC = "asc"
    DESC = "desc"


def _to_task_response(task: Task) -> TaskResponse:
    return TaskResponse(
        id=task.id,
        title=task.title,
        is_done=task.is_done,
        priority=task.priority,
        due_date=task.due_date,
        list_id=task.list_id,
        list_name=task.task_list.name,
        user_id=task.user_id,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def _get_owned_list(db: Session, list_id: int, user_id: int) -> TaskList:
    task_list = db.scalar(
        select(TaskList).where(TaskList.id == list_id, TaskList.user_id == user_id)
    )
    if task_list is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task list not found",
        )
    return task_list


def _get_owned_task(db: Session, task_id: int, user_id: int) -> Task:
    task = db.scalar(
        select(Task)
        .options(joinedload(Task.task_list))
        .where(Task.id == task_id, Task.user_id == user_id)
    )
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return task


@router.get("", response_model=PaginatedTasksResponse)
def get_tasks(
    list_id: int | None = Query(default=None),
    status_filter: TaskStatusFilter = Query(default=TaskStatusFilter.ALL, alias="status"),
    q: str | None = Query(default=None, max_length=200),
    sort_by: TaskSortBy = Query(default=TaskSortBy.CREATED_AT),
    sort_order: SortOrder = Query(default=SortOrder.DESC),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedTasksResponse:
    """List tasks for the authenticated user with filtering, search, sorting, and pagination."""
    filters = [Task.user_id == current_user.id]

    if list_id is not None:
        _get_owned_list(db, list_id, current_user.id)
        filters.append(Task.list_id == list_id)

    if status_filter == TaskStatusFilter.ACTIVE:
        filters.append(Task.is_done.is_(False))
    elif status_filter == TaskStatusFilter.COMPLETED:
        filters.append(Task.is_done.is_(True))

    if q is not None and q.strip():
        search_term = f"%{q.strip()}%"
        filters.append(Task.title.ilike(search_term))

    total = db.scalar(select(func.count(Task.id)).where(*filters)) or 0
    total_pages = max(1, math.ceil(total / page_size))

    priority_rank = case(
        (Task.priority == TaskPriority.HIGH, 3),
        (Task.priority == TaskPriority.MEDIUM, 2),
        (Task.priority == TaskPriority.LOW, 1),
        else_=0,
    )

    order_clauses = []
    if sort_by == TaskSortBy.DUE_DATE:
        # Always keep tasks without a due date after dated tasks
        order_clauses.append(case((Task.due_date.is_(None), 1), else_=0).asc())
        order_clauses.append(
            Task.due_date.asc() if sort_order == SortOrder.ASC else Task.due_date.desc()
        )
    elif sort_by == TaskSortBy.PRIORITY:
        order_clauses.append(
            priority_rank.asc() if sort_order == SortOrder.ASC else priority_rank.desc()
        )
    else:
        order_clauses.append(
            Task.created_at.asc() if sort_order == SortOrder.ASC else Task.created_at.desc()
        )

    order_clauses.append(Task.id.desc())

    offset = (page - 1) * page_size
    stmt = (
        select(Task)
        .options(joinedload(Task.task_list))
        .where(*filters)
        .order_by(*order_clauses)
        .offset(offset)
        .limit(page_size)
    )
    tasks = db.scalars(stmt).all()

    return PaginatedTasksResponse(
        items=[_to_task_response(task) for task in tasks],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    """Create a task in a list owned by the authenticated user."""
    task_list = _get_owned_list(db, payload.list_id, current_user.id)
    task = Task(
        title=payload.title,
        priority=payload.priority,
        due_date=payload.due_date,
        list_id=task_list.id,
        user_id=current_user.id,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    task = _get_owned_task(db, task.id, current_user.id)
    return _to_task_response(task)


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: int,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    """Update a task's title, completion state, priority, due date, or list."""
    task = _get_owned_task(db, task_id, current_user.id)
    fields_set = payload.model_fields_set

    if "list_id" in fields_set and payload.list_id is not None and payload.list_id != task.list_id:
        _get_owned_list(db, payload.list_id, current_user.id)
        task.list_id = payload.list_id

    if "title" in fields_set and payload.title is not None:
        task.title = payload.title

    if "is_done" in fields_set and payload.is_done is not None:
        task.is_done = payload.is_done

    if "priority" in fields_set and payload.priority is not None:
        task.priority = payload.priority

    if "due_date" in fields_set:
        task.due_date = payload.due_date

    db.commit()
    task = _get_owned_task(db, task.id, current_user.id)
    return _to_task_response(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Delete a task owned by the authenticated user."""
    task = _get_owned_task(db, task_id, current_user.id)
    db.delete(task)
    db.commit()

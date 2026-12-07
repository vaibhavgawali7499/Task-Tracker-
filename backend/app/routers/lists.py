from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Task, TaskList, User
from app.schemas import TaskListCreate, TaskListResponse
from app.security import get_current_user

router = APIRouter(prefix="/api/lists", tags=["lists"])


@router.get("", response_model=list[TaskListResponse])
def get_lists(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskListResponse]:
    """Return all task lists belonging to the authenticated user."""
    rows = db.execute(
        select(TaskList, func.count(Task.id).label("task_count"))
        .outerjoin(Task, Task.list_id == TaskList.id)
        .where(TaskList.user_id == current_user.id)
        .group_by(TaskList.id)
        .order_by(TaskList.created_at.asc(), TaskList.id.asc())
    ).all()

    return [
        TaskListResponse(
            id=task_list.id,
            name=task_list.name,
            user_id=task_list.user_id,
            created_at=task_list.created_at,
            task_count=task_count,
        )
        for task_list, task_count in rows
    ]


@router.post("", response_model=TaskListResponse, status_code=status.HTTP_201_CREATED)
def create_list(
    payload: TaskListCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskListResponse:
    """Create a new task list for the authenticated user."""
    existing = db.scalar(
        select(TaskList).where(
            TaskList.user_id == current_user.id,
            func.lower(TaskList.name) == payload.name.lower(),
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have a list with this name",
        )

    task_list = TaskList(name=payload.name, user_id=current_user.id)
    db.add(task_list)
    db.commit()
    db.refresh(task_list)

    return TaskListResponse(
        id=task_list.id,
        name=task_list.name,
        user_id=task_list.user_id,
        created_at=task_list.created_at,
        task_count=0,
    )


@router.delete("/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_list(
    list_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Delete a task list owned by the authenticated user."""
    task_list = db.scalar(
        select(TaskList).where(TaskList.id == list_id, TaskList.user_id == current_user.id)
    )
    if task_list is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task list not found")

    db.delete(task_list)
    db.commit()

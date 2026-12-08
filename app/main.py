"""FastAPI application exposing the task manager REST API and static frontend."""

import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.orm import Session

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

# Make local modules importable both as `uvicorn main:app` (from this folder)
# and as `uvicorn app.main:app` (from the parent folder).
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

import models  # noqa: E402
import schemas  # noqa: E402
from database import Base, engine, get_db  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="Task Manager API", version="1.0.0", lifespan=lifespan)


def _get_task_or_404(db: Session, task_id: int) -> models.Task:
    task = db.get(models.Task, task_id)
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Task {task_id} not found",
        )
    return task


@app.get("/api/tasks", response_model=list[schemas.TaskRead], tags=["tasks"])
def list_tasks(
    db: Session = Depends(get_db),
    task_status: models.TaskStatus | None = Query(default=None, alias="status"),
    priority: models.TaskPriority | None = Query(default=None),
    q: str | None = Query(default=None, description="Search in title and description"),
) -> list[models.Task]:
    stmt = select(models.Task)
    if task_status is not None:
        stmt = stmt.where(models.Task.status == task_status)
    if priority is not None:
        stmt = stmt.where(models.Task.priority == priority)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            models.Task.title.ilike(like) | models.Task.description.ilike(like)
        )
    stmt = stmt.order_by(models.Task.created_at.desc())
    return list(db.scalars(stmt).all())


@app.post(
    "/api/tasks",
    response_model=schemas.TaskRead,
    status_code=status.HTTP_201_CREATED,
    tags=["tasks"],
)
def create_task(payload: schemas.TaskCreate, db: Session = Depends(get_db)) -> models.Task:
    task = models.Task(**payload.model_dump())
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@app.get("/api/tasks/{task_id}", response_model=schemas.TaskRead, tags=["tasks"])
def get_task(task_id: int, db: Session = Depends(get_db)) -> models.Task:
    return _get_task_or_404(db, task_id)


@app.patch("/api/tasks/{task_id}", response_model=schemas.TaskRead, tags=["tasks"])
def update_task(
    task_id: int, payload: schemas.TaskUpdate, db: Session = Depends(get_db)
) -> models.Task:
    task = _get_task_or_404(db, task_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(task, field, value)
    db.commit()
    db.refresh(task)
    return task


@app.delete(
    "/api/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["tasks"]
)
def delete_task(task_id: int, db: Session = Depends(get_db)) -> None:
    task = _get_task_or_404(db, task_id)
    db.delete(task)
    db.commit()


@app.get("/", include_in_schema=False)
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

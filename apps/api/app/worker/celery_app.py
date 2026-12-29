from celery import Celery

from app.config import get_settings

settings = get_settings()

celery_app = Celery(
    "lifeos_worker",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
    include=["app.worker.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_always_eager=settings.celery_task_always_eager,
    task_eager_propagates=False,
    broker_connection_retry_on_startup=True,
    beat_schedule={
        "process-due-reminders-every-minute": {
            "task": "lifeos.process_due_reminders",
            "schedule": 60.0,
        },
    },
)

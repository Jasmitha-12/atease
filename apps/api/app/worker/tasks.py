from __future__ import annotations

import logging
import uuid

from app.database import SessionLocal
from app.services.extraction import ExtractionProviderError, execute_extraction_run
from app.worker.celery_app import celery_app

logger = logging.getLogger(__name__)


@celery_app.task(
    name="lifeos.extract_conversation",
    bind=True,
    max_retries=3,
    default_retry_delay=5,
)
def extract_conversation_task(self, run_id: str) -> dict[str, str]:
    parsed_run_id = uuid.UUID(run_id)
    db = SessionLocal()
    try:
        run = execute_extraction_run(db, run_id=parsed_run_id)
        return {"run_id": str(run.id), "status": run.status}
    except ExtractionProviderError as exc:
        logger.warning(
            "Extraction run %s encountered provider error on attempt %s: %s",
            run_id,
            self.request.retries + 1,
            exc,
        )
        if self.request.retries < self.max_retries:
            countdown = min(60, 2 ** self.request.retries * 5)
            raise self.retry(exc=exc, countdown=countdown)
        return {"run_id": run_id, "status": "failed", "error": str(exc)}
    finally:
        db.close()


@celery_app.task(name="lifeos.process_due_reminders")
def process_due_reminders_task() -> dict[str, int]:
    from app.services.notifications import process_due_reminders

    db = SessionLocal()
    try:
        return process_due_reminders(db)
    finally:
        db.close()

"""Add task-calendar linking and Google sync preferences for Phase 2C.1

Revision ID: 20261229_0005
Revises: 20261229_0004
Create Date: 2026-12-29 11:32:00
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261229_0005"
down_revision = "20261229_0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "tasks",
        sa.Column("linked_calendar_event_id", sa.Uuid(), sa.ForeignKey("calendar_events.id", ondelete="SET NULL"), nullable=True),
    )
    op.add_column("tasks", sa.Column("google_event_id", sa.String(length=255), nullable=True))
    op.add_column("tasks", sa.Column("sync_status", sa.String(length=32), nullable=False, server_default="local_only"))

    op.add_column(
        "notification_preferences",
        sa.Column("auto_sync_deadlines_to_google", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "notification_preferences",
        sa.Column("keep_completed_task_events", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    op.drop_column("notification_preferences", "keep_completed_task_events")
    op.drop_column("notification_preferences", "auto_sync_deadlines_to_google")
    op.drop_column("tasks", "sync_status")
    op.drop_column("tasks", "google_event_id")
    op.drop_column("tasks", "linked_calendar_event_id")

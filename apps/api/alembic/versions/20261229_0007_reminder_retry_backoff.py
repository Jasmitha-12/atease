"""add next_retry_at to task_reminders for exponential backoff recovery

Revision ID: 20261229_0007
Revises: 20261229_0006
Create Date: 2026-12-29
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261229_0007"
down_revision = "20261229_0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "task_reminders",
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("task_reminders", "next_retry_at")

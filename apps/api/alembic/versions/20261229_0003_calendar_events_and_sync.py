"""Add calendar_events and calendar_sync_logs tables for Phase 2B

Revision ID: 20261229_0003
Revises: 20261213_0002
Create Date: 2026-12-29 11:00:00
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261229_0003"
down_revision = "20261213_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "calendar_events",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False, server_default="google_calendar"),
        sa.Column("calendar_id", sa.String(length=255), nullable=False, server_default="primary"),
        sa.Column("calendar_name", sa.String(length=255), nullable=True),
        sa.Column("google_event_id", sa.String(length=255), nullable=True),
        sa.Column("idempotency_key", sa.String(length=128), nullable=True),
        sa.Column("etag", sa.String(length=255), nullable=True),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("location", sa.String(length=500), nullable=True),
        sa.Column("category", sa.String(length=64), nullable=False, server_default="general"),
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_all_day", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default="Asia/Kolkata"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="confirmed"),
        sa.Column("recurrence_rule", sa.Text(), nullable=True),
        sa.Column("recurring_event_id", sa.String(length=255), nullable=True),
        sa.Column("html_link", sa.Text(), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "calendar_id", "google_event_id", name="uq_calendar_events_user_cal_google_id"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_calendar_events_user_idempotency"),
    )
    op.create_index("ix_calendar_events_user_id", "calendar_events", ["user_id"])
    op.create_index("ix_calendar_events_google_event_id", "calendar_events", ["google_event_id"])
    op.create_index("ix_calendar_events_user_start", "calendar_events", ["user_id", "start_at"])

    op.create_table(
        "calendar_sync_logs",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("calendar_id", sa.String(length=255), nullable=False, server_default="primary"),
        sa.Column("sync_mode", sa.String(length=32), nullable=False, server_default="full"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="running"),
        sa.Column("sync_token", sa.Text(), nullable=True),
        sa.Column("events_fetched", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("events_upserted", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("events_deleted", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_calendar_sync_logs_user_id", "calendar_sync_logs", ["user_id"])
    op.create_index("ix_calendar_sync_logs_user_started", "calendar_sync_logs", ["user_id", "started_at"])


def downgrade() -> None:
    op.drop_table("calendar_sync_logs")
    op.drop_table("calendar_events")

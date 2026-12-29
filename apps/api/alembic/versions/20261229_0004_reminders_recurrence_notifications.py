"""Add recurring tasks, reminders, notification preferences, and notifications tables

Revision ID: 20261229_0004
Revises: 20261229_0003
Create Date: 2026-12-29 11:20:00
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261229_0004"
down_revision = "20261229_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "recurring_task_rules",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("priority", sa.String(length=32), nullable=False, server_default="medium"),
        sa.Column("category", sa.String(length=64), nullable=False, server_default="general"),
        sa.Column("rrule", sa.String(length=255), nullable=False),
        sa.Column("time_of_day", sa.String(length=8), nullable=False, server_default="09:00"),
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default="Asia/Kolkata"),
        sa.Column("start_date", sa.String(length=16), nullable=False),
        sa.Column("end_date", sa.String(length=16), nullable=True),
        sa.Column("max_occurrences", sa.Integer(), nullable=True),
        sa.Column("is_paused", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("skipped_dates_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_recurring_rules_user", "recurring_task_rules", ["user_id"])

    op.add_column("tasks", sa.Column("scheduled_start_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("tasks", sa.Column("scheduled_end_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("tasks", sa.Column("category", sa.String(length=64), nullable=False, server_default="general"))
    op.add_column("tasks", sa.Column("source", sa.String(length=32), nullable=False, server_default="manual"))
    op.add_column("tasks", sa.Column("reminders_enabled", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column(
        "tasks",
        sa.Column("recurring_rule_id", sa.Uuid(), sa.ForeignKey("recurring_task_rules.id", ondelete="SET NULL"), nullable=True),
    )
    op.add_column("tasks", sa.Column("occurrence_date", sa.String(length=16), nullable=True))

    op.create_table(
        "task_reminders",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("task_id", sa.Uuid(), sa.ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False),
        sa.Column("offset_minutes", sa.Integer(), nullable=False, server_default="60"),
        sa.Column("scheduled_for", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("idempotency_key", sa.String(length=160), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_task_reminders_user_idempotency"),
    )
    op.create_index("ix_task_reminders_user_id", "task_reminders", ["user_id"])
    op.create_index("ix_task_reminders_task_id", "task_reminders", ["task_id"])
    op.create_index("ix_task_reminders_due_status", "task_reminders", ["status", "scheduled_for"])

    op.create_table(
        "notification_preferences",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("default_reminder_minutes", sa.Integer(), nullable=False, server_default="60"),
        sa.Column("quiet_hours_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("quiet_hours_start", sa.String(length=8), nullable=False, server_default="22:00"),
        sa.Column("quiet_hours_end", sa.String(length=8), nullable=False, server_default="07:00"),
        sa.Column("urgent_bypass_quiet_hours", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("daily_briefing_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("daily_briefing_time", sa.String(length=8), nullable=False, server_default="08:00"),
        sa.Column("motivational_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", name="uq_notification_preferences_user"),
    )

    op.create_table(
        "notifications",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=False, server_default="reminder"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="unread"),
        sa.Column("task_id", sa.Uuid(), sa.ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reminder_id", sa.Uuid(), sa.ForeignKey("task_reminders.id", ondelete="SET NULL"), nullable=True),
        sa.Column("snoozed_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivery_channel", sa.String(length=32), nullable=False, server_default="in_app"),
        sa.Column("delivery_status", sa.String(length=32), nullable=False, server_default="delivered"),
        sa.Column("idempotency_key", sa.String(length=160), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_notifications_user_idempotency"),
    )
    op.create_index("ix_notifications_user_id", "notifications", ["user_id"])
    op.create_index("ix_notifications_user_status_created", "notifications", ["user_id", "status", "created_at"])


def downgrade() -> None:
    op.drop_table("notifications")
    op.drop_table("notification_preferences")
    op.drop_table("task_reminders")
    op.drop_column("tasks", "occurrence_date")
    op.drop_column("tasks", "recurring_rule_id")
    op.drop_column("tasks", "reminders_enabled")
    op.drop_column("tasks", "source")
    op.drop_column("tasks", "category")
    op.drop_column("tasks", "scheduled_end_at")
    op.drop_column("tasks", "scheduled_start_at")
    op.drop_table("recurring_task_rules")

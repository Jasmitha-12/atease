"""add device_tokens and push_deliveries tables for Phase M5 FCM push

Revision ID: 20261229_0008
Revises: 20261229_0007
Create Date: 2026-12-29
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261229_0008"
down_revision = "20261229_0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("fcm_token", sa.Text(), nullable=False),
        sa.Column("platform", sa.String(length=16), nullable=False),
        sa.Column("device_name", sa.String(length=120), nullable=True),
        sa.Column("app_version", sa.String(length=32), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "fcm_token", name="uq_device_tokens_user_token"),
    )
    op.create_index("ix_device_tokens_user_active", "device_tokens", ["user_id", "is_active"])
    op.create_index(
        "uq_device_tokens_active_fcm_token",
        "device_tokens",
        ["fcm_token"],
        unique=True,
        postgresql_where=sa.text("is_active = true"),
    )

    op.create_table(
        "push_deliveries",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "notification_id",
            sa.Uuid(),
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "reminder_id",
            sa.Uuid(),
            sa.ForeignKey("task_reminders.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "device_token_id",
            sa.Uuid(),
            sa.ForeignKey("device_tokens.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("channel", sa.String(length=32), nullable=False, server_default="fcm_mobile"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("idempotency_key", sa.String(length=192), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_attempted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("provider_message_id", sa.String(length=255), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("notification_id", "device_token_id", name="uq_push_deliveries_notif_device"),
        sa.UniqueConstraint("idempotency_key", name="uq_push_deliveries_idempotency"),
    )
    op.create_index("ix_push_deliveries_user_id", "push_deliveries", ["user_id"])
    op.create_index("ix_push_deliveries_notification_id", "push_deliveries", ["notification_id"])
    op.create_index("ix_push_deliveries_device_token_id", "push_deliveries", ["device_token_id"])
    op.create_index("ix_push_deliveries_retry", "push_deliveries", ["status", "next_retry_at"])


def downgrade() -> None:
    op.drop_index("ix_push_deliveries_retry", table_name="push_deliveries")
    op.drop_index("ix_push_deliveries_device_token_id", table_name="push_deliveries")
    op.drop_index("ix_push_deliveries_notification_id", table_name="push_deliveries")
    op.drop_index("ix_push_deliveries_user_id", table_name="push_deliveries")
    op.drop_table("push_deliveries")
    op.drop_index("uq_device_tokens_active_fcm_token", table_name="device_tokens")
    op.drop_index("ix_device_tokens_user_active", table_name="device_tokens")
    op.drop_table("device_tokens")

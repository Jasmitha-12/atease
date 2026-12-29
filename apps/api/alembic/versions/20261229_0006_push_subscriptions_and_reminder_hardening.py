"""Add push_subscriptions table and reminder delivery hardening columns

Revision ID: 20261229_0006
Revises: 20261229_0005
Create Date: 2026-12-29 11:42:00
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261229_0006"
down_revision = "20261229_0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("task_reminders", sa.Column("delivery_channel", sa.String(length=32), nullable=False, server_default="in_app"))
    op.add_column("task_reminders", sa.Column("last_attempted_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "push_subscriptions",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("p256dh", sa.Text(), nullable=False),
        sa.Column("auth", sa.Text(), nullable=False),
        sa.Column("user_agent", sa.String(length=255), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "endpoint", name="uq_push_subscriptions_user_endpoint"),
    )
    op.create_index("ix_push_subscriptions_user", "push_subscriptions", ["user_id"])


def downgrade() -> None:
    op.drop_table("push_subscriptions")
    op.drop_column("task_reminders", "last_attempted_at")
    op.drop_column("task_reminders", "delivery_channel")

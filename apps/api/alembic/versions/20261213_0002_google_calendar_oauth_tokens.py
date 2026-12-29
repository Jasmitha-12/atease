"""Add encrypted OAuth token storage columns to integrations

Revision ID: 20261213_0002
Revises: 20261213_0001
Create Date: 2026-12-13 16:00:00
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261213_0002"
down_revision = "20261213_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("integrations", sa.Column("connected_email", sa.String(length=255), nullable=True))
    op.add_column("integrations", sa.Column("encrypted_access_token", sa.Text(), nullable=True))
    op.add_column("integrations", sa.Column("encrypted_refresh_token", sa.Text(), nullable=True))
    op.add_column("integrations", sa.Column("token_expires_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("integrations", sa.Column("granted_scopes", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("integrations", "granted_scopes")
    op.drop_column("integrations", "token_expires_at")
    op.drop_column("integrations", "encrypted_refresh_token")
    op.drop_column("integrations", "encrypted_access_token")
    op.drop_column("integrations", "connected_email")

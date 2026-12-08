"""Store reusable task preset model checks.

Revision ID: c91be4e63d02
Revises: 9a20c7835b1e
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c91be4e63d02"
down_revision = "9a20c7835b1e"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "task_presets",
        sa.Column("model_checks", sa.JSON().with_variant(postgresql.JSONB(), "postgresql")),
    )


def downgrade() -> None:
    op.drop_column("task_presets", "model_checks")

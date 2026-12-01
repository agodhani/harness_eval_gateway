"""Store the encrypted Bedrock connection.

Revision ID: 9a20c7835b1e
Revises: c7a9e1b3d5f2
"""

import sqlalchemy as sa
from alembic import op

revision = "9a20c7835b1e"
down_revision = "c7a9e1b3d5f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "bedrock_connection",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("region", sa.String(40), nullable=False),
        sa.Column("ciphertext", sa.Text(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("bedrock_connection")

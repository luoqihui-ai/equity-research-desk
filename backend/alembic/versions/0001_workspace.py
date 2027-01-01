"""Owner-scoped workspaces, imports and durable task snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "0001_workspace"
down_revision = None


def owner():
    return sa.Column("owner_id", sa.String(32), sa.ForeignKey("owners.id"), nullable=False, index=True)


def identifier():
    return sa.Column("id", sa.String(32), primary_key=True)


def upgrade():
    op.create_table(
        "owners", identifier(), sa.Column("invite_hash", sa.String(64), nullable=False, unique=True)
    )
    op.create_table(
        "logins",
        sa.Column("digest", sa.String(64), primary_key=True),
        owner(),
        sa.Column("expires", sa.Float(), nullable=False),
    )
    op.create_table(
        "sources", identifier(), owner(),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("field_spec", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("digest", sa.String(64), nullable=False),
        sa.Column("revoked", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "research", identifier(), owner(),
        sa.Column("source_id", sa.String(32), sa.ForeignKey("sources.id"), index=True),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, index=True),
        sa.Column("question", sa.String(500), nullable=False),
        sa.Column("subject", sa.String(100), nullable=False),
        sa.Column("as_of", sa.String(10), nullable=False),
        sa.Column("mapping", sa.JSON(), nullable=False),
        sa.Column("suggestion", sa.String(16), nullable=False),
        sa.Column("tasks", sa.JSON(), nullable=False),
        sa.Column("events", sa.JSON(), nullable=False),
        sa.Column("saved", sa.JSON(), nullable=False),
        sa.Column("analysis", sa.JSON()),
        sa.Column("error", sa.String()),
    )


def downgrade():
    raise RuntimeError("含研究资料的数据库不支持自动删除。")

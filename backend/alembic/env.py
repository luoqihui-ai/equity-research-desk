from alembic import context
from app.db import Base, Database, data_path


def run(connection):
    context.configure(connection=connection, target_metadata=Base.metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


supplied = context.config.attributes.get("connection")
if supplied is not None:
    run(supplied)
else:
    db = Database(data_path())
    with db.engine.begin() as connection:
        run(connection)
    db.engine.dispose()

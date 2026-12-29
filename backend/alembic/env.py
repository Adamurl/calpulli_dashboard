from alembic import context
from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import include_owned_name
from app.db.session import build_engine
from app.modules.contact_messages import models as contact_messages_models  # noqa: F401
from app.modules.gmail import models as gmail_models  # noqa: F401
from app.modules.mny import (  # noqa: F401
    booking_access_models,  # noqa: F401
    booking_models,  # noqa: F401
    outreach_job_models,
    outreach_template_models,
    segment_models,
)
from app.modules.mny import models as mny_models  # noqa: F401
from app.modules.mny import spot_inventory as mny_spot_inventory  # noqa: F401
from app.modules.outlook import models as outlook_models  # noqa: F401
from app.modules.presentations import email_models, models, operations_models  # noqa: F401

# Import additional module models here before accessing Base.metadata.
target_metadata = Base.metadata
settings = Settings()

if context.is_offline_mode():
    context.configure(
        url=settings.database_url.get_secret_value(),
        target_metadata=target_metadata,
        include_name=include_owned_name,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = build_engine(settings)
    try:
        with engine.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                include_name=include_owned_name,
            )
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()

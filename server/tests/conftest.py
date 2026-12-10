import os
import tempfile

# Tests never open or modify the development database.
_temp = tempfile.TemporaryDirectory(prefix="renoflow-tests-")
os.environ.update(DATABASE_URL=f"sqlite:///{_temp.name}/test.db", UPLOAD_DIR=f"{_temp.name}/uploads",
                  AI_PROVIDER="mock", APP_ENV="development", SECRET_KEY="test-only-key-with-at-least-32-bytes")

import pytest
from fastapi.testclient import TestClient
from app.db import Base, engine
from app.main import app, _demo_rate_buckets


@pytest.fixture
def client():
    Base.metadata.drop_all(engine)
    _demo_rate_buckets.clear()
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    _demo_rate_buckets.clear()

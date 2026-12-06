
import os
import uvicorn

from main import app

if __name__ == "__main__":
    uvicorn.run(
        app,
        host=os.getenv("WAREHOUSE_BIND_HOST", "127.0.0.1"),
        port=8000,
        log_config=None,
        access_log=False
    )

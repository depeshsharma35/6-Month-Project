"""DemandIQ Python service entrypoint.

Run from server/ with: uvicorn src.ml.main:app --host 127.0.0.1 --port 8000
"""
from src.ml.api import app

__all__ = ["app"]

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("src.ml.main:app", host="127.0.0.1", port=8000, reload=False)
